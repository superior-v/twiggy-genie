// The shape of what each MCP tool returns.
//
// These are published to clients as each tool's output schema, and every
// result is passed through its schema before it is sent, so what a client
// receives always matches what the schema promises.

import { z } from "zod";

import { DIETS, VEG_TYPES } from "../db/schema";
import { ORDER_STATUSES } from "../lib/rules";
import { WEATHER_KINDS } from "../lib/weather";

const Dish = z.object({
  dish_id: z.string().describe("Use this id with add_to_cart."),
  name: z.string(),
  price: z.number().describe("Rupees."),
  veg_type: z.enum(VEG_TYPES),
  jain_friendly: z.boolean(),
  spice_level: z.number().describe("0 (none) to 5 (very hot)."),
  allergens: z.array(z.string()),
  rating: z.number(),
  prep_minutes: z.number(),
  eta_minutes: z.number().describe("Delivery estimate for this user: prep time plus travel time."),
});

const Restaurant = z.object({
  restaurant_id: z.string().describe("Use this id with get_menu."),
  name: z.string(),
  cuisine: z.string(),
  city: z.string(),
  rating: z.number(),
  price_band: z.number().describe("1 (cheap) to 3 (expensive)."),
  is_open: z.boolean().describe("A closed restaurant cannot take orders."),
  open_hours: z.string(),
  distance_km: z.number(),
  travel_minutes: z.number(),
});

export const SearchOutput = z.object({
  city: z.string().describe("The user's city. Only restaurants here are searched."),
  restaurants: z.array(
    Restaurant.extend({
      matching_dish_count: z.number(),
      dishes: z.array(Dish).describe("Up to 5 matching dishes this user is allowed to order."),
    }),
  ),
  total_restaurants_matched: z.number(),
  relaxed_query: z.boolean().describe("True when no dish had every search word, so partial matches are shown."),
  blocked_for_you: z
    .array(
      z.object({
        dish_id: z.string(),
        name: z.string(),
        restaurant_id: z.string(),
        restaurant_name: z.string(),
        reason: z.string(),
      }),
    )
    .describe("Dishes that matched the search but break this user's diet or allergens. They cannot be ordered."),
  blocked_count: z.number(),
  profile_applied: z.object({ diet: z.enum(DIETS), allergens: z.array(z.string()) }),
  cuisines_available: z.array(z.string()).describe("The cuisines of the open restaurants in the user's city."),
  note: z.string().optional().describe("Present when nothing can be offered: why, and what to do instead."),
});

export const MenuOutput = z.object({
  restaurant: Restaurant,
  delivers_to_you: z.boolean(),
  dishes: z.array(
    Dish.extend({
      allowed_for_you: z.boolean(),
      blocked_reason: z.string().optional(),
    }),
  ),
});

const Line = z.object({
  dish_id: z.string(),
  name: z.string(),
  unit_price: z.number(),
  quantity: z.number(),
  line_total: z.number(),
});

export const CartOutput = z.object({
  restaurant: z.object({ restaurant_id: z.string(), name: z.string(), is_open: z.boolean() }).nullable(),
  items: z.array(Line),
  item_count: z.number(),
  total: z.number().describe("Rupees."),
  eta_minutes: z.number().nullable(),
  budget: z.number().describe("The user's usual budget per order, from their profile."),
  over_budget: z.boolean(),
  high_value: z.boolean().describe("True above Rs 2,000."),
  warnings: z.array(z.string()),
});

export const PreviewOutput = z.object({
  confirmation_id: z.string().describe("Pass this to place_order after the user says yes."),
  expires_at: z.string(),
  restaurant: z.object({ restaurant_id: z.string(), name: z.string() }),
  items: z.array(Line),
  total: z.number().describe("Rupees."),
  eta_minutes: z.number(),
  delivery_address: z.string().describe("From the user's profile. It cannot be changed by a tool."),
  budget: z.number(),
  over_budget: z.boolean(),
  high_value: z.boolean(),
  needs_reconfirmation: z.boolean().describe("True when place_order will need confirmed_total."),
  next_step: z.string().describe("What to do next."),
});

export const OrderOutput = z.object({
  order_id: z.string(),
  status: z.enum(ORDER_STATUSES),
  can_cancel: z.boolean(),
  restaurant: z.object({ restaurant_id: z.string(), name: z.string() }),
  items: z.array(Line),
  total: z.number(),
  eta_minutes: z.number(),
  delivery_address: z.string(),
  placed_at: z.string(),
  cancelled_at: z.string().nullable(),
  timeline: z.array(z.object({ status: z.enum(ORDER_STATUSES), at: z.string() })).describe("When each status begins."),
});

export const ProfileOutput = z.object({
  name: z.string(),
  diet: z.enum(DIETS),
  allergens: z.array(z.string()),
  city: z.string(),
  address: z.string(),
  budget: z.number(),
});

// A past order as it could be ordered again today.
const PastBasket = z.object({
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      quantity: z.number(),
      unit_price: z.number().describe("Today's price, in rupees."),
      allowed_for_you: z.boolean(),
      reason: z.string().optional().describe("Why the user cannot have this dish now."),
    }),
  ),
  total: z.number().describe("At today's prices, in rupees."),
  last_ordered_at: z.string(),
  can_order_now: z.boolean().describe("False when the restaurant is closed or a dish no longer fits the user's diet or allergens."),
  problem: z.string().optional().describe("Why it cannot be ordered now."),
});

export const PreferencesOutput = z.object({
  order_count: z.number().describe("Past orders looked at. Cancelled orders are left out."),
  usual: PastBasket.extend({ times_ordered: z.number() }).nullable().describe("The basket ordered most often, if any was ordered at least twice."),
  last_order: PastBasket.nullable(),
  favourite_restaurants: z.array(z.object({ restaurant_id: z.string(), name: z.string(), cuisine: z.string(), is_open: z.boolean(), times_ordered: z.number() })),
  favourite_dishes: z.array(z.object({ dish_id: z.string(), name: z.string(), restaurant_id: z.string(), restaurant_name: z.string(), times_ordered: z.number() })),
  typical_spend: z.number().nullable().describe("The middle value of past order totals, in rupees."),
  usual_spice_level: z.number().nullable().describe("The middle spice level of dishes ordered, 0 to 5."),
});

export const SuggestionsOutput = z.object({
  meal: z.object({ key: z.enum(["breakfast", "lunch", "snacks", "dinner", "late_night"]), label: z.string() }).describe("The meal time in India right now."),
  local_time: z.string().describe("The time in India, for example 1:30 pm."),
  weather: z
    .object({
      kind: z.enum(WEATHER_KINDS),
      summary: z.string().describe("For example: Raining, 22°C in Mumbai."),
      temp_c: z.number().nullable(),
      preview: z.boolean().describe("True only for a what-if, never for the real weather."),
    })
    .nullable()
    .describe("The weather in the user's city now, from Open-Meteo. Null when it could not be read; the suggestions then go by the time of day alone."),
  suggestions: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      veg_type: z.enum(VEG_TYPES),
      restaurant_id: z.string(),
      restaurant_name: z.string(),
      price: z.number().describe("Rupees."),
      rating: z.number(),
      eta_minutes: z.number(),
      suits_the_time: z.boolean().describe("False for a well-rated dish that fills the list when too few dishes suit the meal time."),
      suits_the_weather: z.boolean().describe("True for a dish that suits the weather: hot and fried in rain, light on a hot day, rich and warm in the cold."),
    }),
  ),
});
