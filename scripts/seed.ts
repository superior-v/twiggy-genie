// Load the dataset in data/ into the database.
//
//   npm run db:seed
//
// Safe to run more than once: rows that already exist are left alone.

import { readFileSync } from "node:fs";

import { z } from "zod";

import { db } from "../src/db/client";
import { dishes, restaurants, VEG_TYPES } from "../src/db/schema";

// The shape of the dataset files. Parsing with these stops the seed with a
// clear error if a file is not what we expect.
const RestaurantRow = z.object({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  description: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number(),
  open_hours: z.string().regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/),
  is_open: z.boolean(),
  price_band: z.number().int(),
});

const DishRow = z.object({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string(),
  name: z.string(),
  veg_type: z.enum(VEG_TYPES),
  jain_friendly: z.boolean(),
  spice_level: z.number().int(),
  allergens: z.array(z.string()),
  price: z.number().int(),
  prep_minutes: z.number().int(),
  rating: z.number(),
});

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

async function main() {
  const restaurantRows = z.array(RestaurantRow).parse(readJson("data/restaurants.json"));
  const dishRows = z.array(DishRow).parse(readJson("data/dishes.json"));

  await db
    .insert(restaurants)
    .values(
      restaurantRows.map((r) => ({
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
      })),
    )
    .onConflictDoNothing();

  // 3,000 dishes in chunks, to stay well under Postgres's parameter limit.
  const CHUNK = 500;
  for (let start = 0; start < dishRows.length; start += CHUNK) {
    await db
      .insert(dishes)
      .values(
        dishRows.slice(start, start + CHUNK).map((d) => ({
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
        })),
      )
      .onConflictDoNothing();
  }

  const restaurantCount = await db.$count(restaurants);
  const dishCount = await db.$count(dishes);
  console.log(`Database now has ${restaurantCount} restaurants and ${dishCount} dishes.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
