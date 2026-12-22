// Restaurants and dishes: loading them, searching them, showing a menu.
//
// The catalogue never changes while the app runs, so each server instance
// loads it from Postgres once and keeps it in memory. User data (carts,
// orders) is always read from the database.

import { z } from "zod";

import { db } from "../db/client";
import { dishes, restaurants } from "../db/schema";
import { AppError } from "./errors";
import {
  checkDishForUser,
  distanceKm,
  etaMinutes,
  travelMinutes,
  type EaterProfile,
  type LatLng,
} from "./rules";

export type Restaurant = typeof restaurants.$inferSelect;
export type Dish = typeof dishes.$inferSelect;

// ---------- loading ----------

export type Catalogue = {
  restaurants: Map<string, Restaurant>;
  dishes: Map<string, Dish>;
  dishesByRestaurant: Map<string, Dish[]>;
};

export function buildCatalogue(restaurantRows: Restaurant[], dishRows: Dish[]): Catalogue {
  const dishesByRestaurant = new Map<string, Dish[]>();
  for (const dish of dishRows) {
    const list = dishesByRestaurant.get(dish.restaurantId) ?? [];
    list.push(dish);
    dishesByRestaurant.set(dish.restaurantId, list);
  }
  return {
    restaurants: new Map(restaurantRows.map((r) => [r.id, r])),
    dishes: new Map(dishRows.map((d) => [d.id, d])),
    dishesByRestaurant,
  };
}

const RELOAD_AFTER_MS = 10 * 60 * 1000;
let cached: { loadedAt: number; catalogue: Promise<Catalogue> } | null = null;

/** The whole catalogue, from memory when possible. Reloaded every 10 minutes. */
export function getCatalogue(): Promise<Catalogue> {
  if (!cached || Date.now() - cached.loadedAt > RELOAD_AFTER_MS) {
    const catalogue = Promise.all([db.select().from(restaurants), db.select().from(dishes)]).then(
      ([restaurantRows, dishRows]) => buildCatalogue(restaurantRows, dishRows),
    );
    cached = { loadedAt: Date.now(), catalogue };
    catalogue.catch(() => (cached = null)); // never keep a failed load
  }
  return cached.catalogue;
}

// ---------- output shapes (the same JSON for the REST API and the MCP tools) ----------

function dishOut(dish: Dish, travel: number) {
  return {
    dish_id: dish.id,
    name: dish.name,
    price: dish.price,
    veg_type: dish.vegType,
    jain_friendly: dish.jainFriendly,
    spice_level: dish.spiceLevel,
    allergens: dish.allergens,
    rating: dish.rating,
    prep_minutes: dish.prepMinutes,
    eta_minutes: etaMinutes(dish.prepMinutes, travel),
  };
}

// The description column is left out on purpose: it is untrusted text.
function restaurantOut(restaurant: Restaurant, customer: LatLng) {
  return {
    restaurant_id: restaurant.id,
    name: restaurant.name,
    cuisine: restaurant.cuisine,
    city: restaurant.city,
    rating: restaurant.rating,
    price_band: restaurant.priceBand,
    is_open: restaurant.isOpen,
    open_hours: restaurant.openHours,
    distance_km: Math.round(distanceKm(restaurant, customer) * 10) / 10,
    travel_minutes: travelMinutes(restaurant, customer),
  };
}

// ---------- search ----------

// The descriptions are part of the MCP tool schema: an AI assistant reads them
// to decide which filters to send.
export const SearchFilters = z.object({
  query: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe("Words from a dish or restaurant name, for example 'chicken biryani' or 'dosa'. Leave out for a general search."),
  cuisine: z
    .string()
    .trim()
    .max(40)
    .optional()
    .describe("One of: South Indian, North Indian, Chinese, Biryani, Street Food, Seafood, Healthy, Desserts. Not every city has every cuisine; results list cuisines_available."),
  veg_only: z.boolean().optional().describe("Only vegetarian dishes. The user's saved diet is applied automatically; use this for extra narrowing."),
  max_price: z.number().positive().optional().describe("Highest price of one dish, in rupees."),
  min_rating: z.number().min(0).max(5).optional().describe("Lowest restaurant rating, 0 to 5."),
  max_eta_minutes: z.number().positive().optional().describe("Longest acceptable delivery time in minutes (prep plus travel)."),
  min_spice_level: z.number().int().min(0).max(5).optional().describe("Spice level from 0 (none) to 5 (very hot). Use 4 for 'spicy'."),
  max_spice_level: z.number().int().min(0).max(5).optional().describe("Use 1 or 2 for 'mild' or 'less spicy'."),
  include_closed: z.boolean().optional().describe("Also list restaurants that are closed. They cannot take orders."),
  limit: z.number().int().min(1).max(20).optional().describe("How many restaurants to return. Default 5."),
});
export type SearchFilters = z.infer<typeof SearchFilters>;

const DEFAULT_RESTAURANT_LIMIT = 5;
const DISHES_PER_RESTAURANT = 5;
const BLOCKED_EXAMPLES = 5;

// Filler words that say nothing about what food is wanted.
const FILLER = new Set(
  "a an the some something anything any food dish dishes meal order please for me i want get with and of".split(" "),
);

function queryWords(query: string | undefined): string[] {
  if (!query) return [];
  return query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !FILLER.has(word));
}

function containsWord(text: string, word: string): boolean {
  // "biryanis" should still find "Biryani"
  return text.includes(word) || (word.length > 3 && word.endsWith("s") && text.includes(word.slice(0, -1)));
}

type SearchInput = {
  restaurants: Restaurant[]; // the restaurants in the customer's city
  dishesByRestaurant: Map<string, Dish[]>;
  filters: SearchFilters;
  profile: EaterProfile;
  location: LatLng;
};

type Hit = {
  restaurant: Restaurant;
  travel: number;
  allowed: { dish: Dish; wordsMatched: number }[];
  blocked: { dish: Dish; reason: string }[];
};

function findHits(input: SearchInput, words: string[], needAllWords: boolean): Hit[] {
  const { filters, profile, location } = input;
  const hits: Hit[] = [];

  for (const restaurant of input.restaurants) {
    if (!restaurant.isOpen && !filters.include_closed) continue;
    if (filters.cuisine && !restaurant.cuisine.toLowerCase().includes(filters.cuisine.toLowerCase())) continue;
    if (filters.min_rating !== undefined && restaurant.rating < filters.min_rating) continue;

    const travel = travelMinutes(restaurant, location);
    const hit: Hit = { restaurant, travel, allowed: [], blocked: [] };

    for (const dish of input.dishesByRestaurant.get(restaurant.id) ?? []) {
      if (filters.veg_only && dish.vegType !== "veg") continue;
      if (filters.max_price !== undefined && dish.price > filters.max_price) continue;
      if (filters.min_spice_level !== undefined && dish.spiceLevel < filters.min_spice_level) continue;
      if (filters.max_spice_level !== undefined && dish.spiceLevel > filters.max_spice_level) continue;
      if (filters.max_eta_minutes !== undefined && etaMinutes(dish.prepMinutes, travel) > filters.max_eta_minutes) continue;

      const text = `${dish.name} ${restaurant.name} ${restaurant.cuisine}`.toLowerCase();
      const wordsMatched = words.filter((word) => containsWord(text, word)).length;
      if (words.length > 0 && (needAllWords ? wordsMatched < words.length : wordsMatched === 0)) continue;

      // The dish fits the request. Now: may this user have it?
      const verdict = checkDishForUser(profile, dish);
      if (verdict.allowed) hit.allowed.push({ dish, wordsMatched });
      else hit.blocked.push({ dish, reason: verdict.reason });
    }

    if (hit.allowed.length > 0 || hit.blocked.length > 0) hits.push(hit);
  }
  return hits;
}

/** The cheapest dish the same search finds for this user once the price limit is dropped. */
function cheapestWithoutPriceLimit(input: SearchInput, words: string[]) {
  const withoutLimit = { ...input, filters: { ...input.filters, max_price: undefined } };
  return findHits(withoutLimit, words, true)
    .flatMap((hit) => hit.allowed.map(({ dish }) => ({ dish, restaurant: hit.restaurant })))
    .sort((a, b) => a.dish.price - b.dish.price)[0];
}

/** The cuisines of the restaurants that are open, sorted. Tells an assistant what it can offer here. */
export function cuisinesAvailable(cityRestaurants: Restaurant[]): string[] {
  return [...new Set(cityRestaurants.filter((r) => r.isOpen).map((r) => r.cuisine))].sort();
}

/**
 * Search one city's restaurants. Pure: no database, so it is unit-tested directly.
 * Dishes that break the user's diet or allergens never appear in the results;
 * a few are listed separately under blocked_for_you, with the reason.
 */
export function searchCatalogue(input: SearchInput) {
  const words = queryWords(input.filters.query);
  let hits = findHits(input, words, true);
  // Nothing has every word ("paneer biryani")? Show what matches any of them.
  const relaxed = hits.length === 0 && words.length > 1;
  if (relaxed) hits = findHits(input, words, false);

  const withFood = hits
    .filter((hit) => hit.allowed.length > 0)
    .sort((a, b) => b.restaurant.rating - a.restaurant.rating || a.travel - b.travel);
  const blocked = hits.flatMap((hit) => hit.blocked.map((b) => ({ ...b, restaurant: hit.restaurant })));

  // An empty result should say why, so an assistant tells the user instead of searching again and again.
  const cuisines = cuisinesAvailable(input.restaurants);
  const wanted = input.filters.cuisine?.toLowerCase();
  const cuisineMissing = wanted !== undefined && !cuisines.some((cuisine) => cuisine.toLowerCase().includes(wanted));
  const limit = input.filters.max_price;
  const cheapest = withFood.length === 0 && limit !== undefined ? cheapestWithoutPriceLimit(input, words) : undefined;
  const note =
    withFood.length > 0
      ? undefined
      : cuisineMissing
        ? `No open restaurant in this city serves ${input.filters.cuisine}. See cuisines_available.`
        : cheapest
          ? `Nothing matches under Rs ${limit}. Without the price limit, the cheapest match is ${cheapest.dish.name} (${cheapest.dish.id}) at ${cheapest.restaurant.name} (${cheapest.restaurant.id}) for Rs ${cheapest.dish.price}. Tell the user, and ask before going above their limit.`
          : blocked.length > 0
          ? "Every match breaks this user's diet or allergens (see blocked_for_you). Offer something else from cuisines_available."
          : "Nothing in this city matches. Searching again with similar words will not help: loosen a filter, or offer something from cuisines_available.";

  return {
    restaurants: withFood.slice(0, input.filters.limit ?? DEFAULT_RESTAURANT_LIMIT).map((hit) => ({
      ...restaurantOut(hit.restaurant, input.location),
      matching_dish_count: hit.allowed.length,
      dishes: hit.allowed
        .sort((a, b) => b.wordsMatched - a.wordsMatched || b.dish.rating - a.dish.rating || a.dish.price - b.dish.price)
        .slice(0, DISHES_PER_RESTAURANT)
        .map(({ dish }) => dishOut(dish, hit.travel)),
    })),
    total_restaurants_matched: withFood.length,
    // True when no dish had every search word, so partial matches are shown instead.
    relaxed_query: relaxed,
    blocked_for_you: blocked.slice(0, BLOCKED_EXAMPLES).map(({ dish, reason, restaurant }) => ({
      dish_id: dish.id,
      name: dish.name,
      restaurant_id: restaurant.id,
      restaurant_name: restaurant.name,
      reason,
    })),
    blocked_count: blocked.length,
    profile_applied: { diet: input.profile.diet, allergens: input.profile.allergens },
    cuisines_available: cuisines,
    ...(note ? { note } : {}),
  };
}

/** The cuisines a user can order from: those of the open restaurants in their city. */
export async function cuisinesInCity(city: string): Promise<string[]> {
  const catalogue = await getCatalogue();
  return cuisinesAvailable([...catalogue.restaurants.values()].filter((r) => r.city === city));
}

type Customer = EaterProfile & LatLng & { city: string };

/** Search the restaurants that deliver to this user (those in their city). */
export async function searchRestaurants(user: Customer, filters: SearchFilters) {
  const catalogue = await getCatalogue();
  const result = searchCatalogue({
    restaurants: [...catalogue.restaurants.values()].filter((r) => r.city === user.city),
    dishesByRestaurant: catalogue.dishesByRestaurant,
    filters,
    profile: user,
    location: user,
  });
  return { city: user.city, ...result };
}

// ---------- menu ----------

/** A restaurant's full menu. Every dish says whether this user may have it, and why not. */
export async function getMenu(user: Customer, restaurantId: string) {
  const catalogue = await getCatalogue();
  const restaurant = catalogue.restaurants.get(restaurantId.trim().toUpperCase());
  if (!restaurant) {
    throw new AppError("NOT_FOUND", `There is no restaurant with id ${restaurantId}.`);
  }
  const travel = travelMinutes(restaurant, user);
  const menu = (catalogue.dishesByRestaurant.get(restaurant.id) ?? []).map((dish) => {
    const verdict = checkDishForUser(user, dish);
    return {
      ...dishOut(dish, travel),
      allowed_for_you: verdict.allowed,
      ...(verdict.allowed ? {} : { blocked_reason: verdict.reason }),
    };
  });
  return {
    restaurant: restaurantOut(restaurant, user),
    delivers_to_you: restaurant.city === user.city,
    dishes: menu,
  };
}
