// A user's profile: what they eat, what they must avoid, where they are and
// what they usually spend. Used by sign-up, the profile page and /api/eval/token.

import { z } from "zod";

import type { User } from "./auth";
import { CITIES, CITY_CENTRES, findCity } from "./cities";
import { AppError } from "./errors";
import { normalizeAllergens, parseDiet } from "./rules";

export const DEFAULT_BUDGET = 500;

/** What a client may send. Diet and city are free text here and are resolved below. */
export const ProfileInput = z.object({
  diet: z.string(),
  allergens: z.array(z.string().max(40)).max(20).default([]),
  city: z.string(),
  budget: z.coerce.number().int().min(1).max(100_000).default(DEFAULT_BUDGET), // accepts 500 or "500"
  address: z.string().trim().max(200).optional(),
});

/** Turn checked input into the columns stored on the user row. */
export function resolveProfile(input: z.infer<typeof ProfileInput>) {
  const diet = parseDiet(input.diet);
  if (!diet) {
    throw new AppError("VALIDATION", "diet must be one of: veg, jain, eggetarian, nonveg.");
  }
  const city = findCity(input.city);
  if (!city) {
    throw new AppError("VALIDATION", `We deliver in: ${CITIES.join(", ")}.`);
  }
  // There is no geocoding: a user's delivery point is their city's centre.
  // The address text is kept for display and is copied onto each order.
  return {
    diet,
    allergens: normalizeAllergens(input.allergens),
    city,
    address: input.address || `${city} city centre`,
    lat: CITY_CENTRES[city].lat,
    lng: CITY_CENTRES[city].lng,
    budget: input.budget,
  };
}

/** A guest ("try it without signing up"): no email, and not made by the test endpoint. */
export function isGuest(user: Pick<User, "email" | "isEval">): boolean {
  return user.email === null && !user.isEval;
}

/** The profile as returned by the API. Never includes the password hash. */
export function publicProfile(user: User) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    is_guest: isGuest(user),
    diet: user.diet,
    allergens: user.allergens,
    city: user.city,
    address: user.address,
    budget: user.budget,
  };
}
