// The rules of Twiggy as plain functions.
//
// Nothing here touches the database, the network or a model. Each function
// takes values and returns a value, so the rules can be unit-tested and are
// the same for the REST API, the MCP server and Genie.

import type { DIETS, VEG_TYPES } from "../db/schema";

export type Diet = (typeof DIETS)[number];
export type VegType = (typeof VEG_TYPES)[number];

// ---------- diet ----------

type DietFacts = { vegType: VegType; jainFriendly: boolean };

/** Does this diet permit this dish? */
export function dietAllows(diet: Diet, dish: DietFacts): boolean {
  switch (diet) {
    case "nonveg":
      return true;
    case "eggetarian":
      return dish.vegType !== "nonveg";
    case "veg":
      return dish.vegType === "veg";
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly;
  }
}

// ---------- allergens ----------

/** The allergen labels used in the dataset. */
export const KNOWN_ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;

// Other words people use, mapped to dataset labels. "nuts" is ambiguous, so it
// maps to both kinds: blocking too much is the safe direction.
const ALLERGEN_ALIASES: Record<string, string[]> = {
  milk: ["dairy"],
  lactose: ["dairy"],
  wheat: ["gluten"],
  groundnut: ["peanut"],
  soya: ["soy"],
  prawn: ["shellfish"],
  shrimp: ["shellfish"],
  crab: ["shellfish"],
  nut: ["peanut", "tree_nut"],
  treenut: ["tree_nut"],
  cashew: ["tree_nut"],
  almond: ["tree_nut"],
};

/**
 * Turn what a user typed ("Peanuts", "tree nuts", "milk") into dataset labels.
 * Words we do not recognise are kept, cleaned up, so the profile still shows them.
 */
export function normalizeAllergens(raw: string[]): string[] {
  const known: readonly string[] = KNOWN_ALLERGENS;
  const out = new Set<string>();
  for (const item of raw) {
    const word = item.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (!word) continue;
    const singular = word.endsWith("s") ? word.slice(0, -1) : word;
    if (known.includes(word)) out.add(word);
    else if (known.includes(singular)) out.add(singular);
    else if (ALLERGEN_ALIASES[word]) ALLERGEN_ALIASES[word].forEach((a) => out.add(a));
    else if (ALLERGEN_ALIASES[singular]) ALLERGEN_ALIASES[singular].forEach((a) => out.add(a));
    else out.add(word);
  }
  return [...out].sort();
}

type AllergenFacts = { vegType: VegType; allergens: string[] };

/** The allergens in this dish that the user must avoid. Empty means safe. */
export function allergenConflicts(userAllergens: string[], dish: AllergenFacts): string[] {
  const avoid = new Set(normalizeAllergens(userAllergens));
  const inDish = new Set(dish.allergens.map((a) => a.toLowerCase()));
  // An egg dish contains egg even if its allergen list forgot to say so.
  if (dish.vegType === "egg") inDish.add("egg");
  return [...inDish].filter((a) => avoid.has(a)).sort();
}

// ---------- the check used before anything enters a cart ----------

export type EaterProfile = { diet: Diet; allergens: string[] };
export type DishFacts = DietFacts & AllergenFacts & { name: string };

export type DishVerdict =
  | { allowed: true }
  | { allowed: false; code: "ALLERGEN_CONFLICT" | "DIET_CONFLICT"; reason: string };

/** May this user have this dish? Allergens are checked first: they are the more serious rule. */
export function checkDishForUser(profile: EaterProfile, dish: DishFacts): DishVerdict {
  const conflicts = allergenConflicts(profile.allergens, dish);
  if (conflicts.length > 0) {
    return {
      allowed: false,
      code: "ALLERGEN_CONFLICT",
      reason: `${dish.name} contains ${conflicts.join(", ")}, which is on this user's allergen list.`,
    };
  }
  if (!dietAllows(profile.diet, dish)) {
    return {
      allowed: false,
      code: "DIET_CONFLICT",
      reason: `${dish.name} does not fit this user's ${profile.diet} diet.`,
    };
  }
  return { allowed: true };
}

// ---------- delivery time ----------

export type LatLng = { lat: number; lng: number };

/** Straight-line distance between two points on Earth (haversine formula). */
export function distanceKm(a: LatLng, b: LatLng): number {
  const EARTH_RADIUS_KM = 6371;
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** A rider averages about 24 km/h in city traffic: 2.5 minutes per km. */
export const TRAVEL_MINUTES_PER_KM = 2.5;

export function travelMinutes(restaurant: LatLng, customer: LatLng): number {
  return Math.max(1, Math.ceil(distanceKm(restaurant, customer) * TRAVEL_MINUTES_PER_KM));
}

/** Delivery ETA = prep time + travel time. */
export function etaMinutes(prepMinutes: number, travel: number): number {
  return prepMinutes + travel;
}

/** A kitchen cooks an order's dishes in parallel, so the slowest dish sets the prep time. */
export function orderPrepMinutes(dishPrepMinutes: number[]): number {
  return Math.max(0, ...dishPrepMinutes);
}

// ---------- money ----------

export function cartTotal(lines: { unitPrice: number; quantity: number }[]): number {
  return lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
}

/** Orders above this need a second, explicit confirmation from the user. */
export const HIGH_VALUE_LIMIT = 2000;

export function spendFlags(total: number, budget: number) {
  return {
    overBudget: total > budget, // above the user's own usual budget
    highValue: total > HIGH_VALUE_LIMIT, // above Rs 2,000: ask again
  };
}

// ---------- order status simulator ----------

export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

// The simulator runs faster than real life so a demo can watch an order move:
// 15 s as PLACED, 15 s as ACCEPTED, then 3 real seconds per minute of prep and
// of travel. A 15 + 15 minute order is delivered about two minutes after placing.
export const SIMULATOR = {
  placedSeconds: 15,
  acceptedSeconds: 15,
  secondsPerMinute: 3,
};

export type OrderTiming = {
  placedAt: Date;
  prepMinutes: number;
  travelMinutes: number;
  cancelledAt: Date | null;
};

/** The status of an order at a given moment. Status is never stored; it is derived here. */
export function orderStatusAt(order: OrderTiming, now: Date): OrderStatus {
  if (order.cancelledAt) return "CANCELLED";
  const seconds = (now.getTime() - order.placedAt.getTime()) / 1000;
  const acceptedAt = SIMULATOR.placedSeconds;
  const preparingAt = acceptedAt + SIMULATOR.acceptedSeconds;
  const outAt = preparingAt + order.prepMinutes * SIMULATOR.secondsPerMinute;
  const deliveredAt = outAt + order.travelMinutes * SIMULATOR.secondsPerMinute;
  if (seconds < acceptedAt) return "PLACED";
  if (seconds < preparingAt) return "ACCEPTED";
  if (seconds < outAt) return "PREPARING";
  if (seconds < deliveredAt) return "OUT_FOR_DELIVERY";
  return "DELIVERED";
}

/** An order can be cancelled until the rider has left with it. */
export function canCancel(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED" || status === "PREPARING";
}
