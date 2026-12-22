// Create the demo accounts listed in the README, with a few past orders, so
// that "your usual" works the moment someone logs in.
//
//   npm run db:seed-demo
//
// Safe to run again: it resets the demo accounts' profile, password, cart and
// order history. It touches no other user.

import { randomBytes } from "node:crypto";

import { eq } from "drizzle-orm";

import { db } from "../src/db/client";
import { cartItems, orderItems, orderPreviews, orders, users } from "../src/db/schema";
import { hashPassword } from "../src/lib/auth";
import { getCatalogue, type Catalogue, type Dish } from "../src/lib/catalogue";
import { resolveProfile } from "../src/lib/profile";
import { checkDishForUser, orderPrepMinutes, travelMinutes } from "../src/lib/rules";

// Demo accounts only. The password is public on purpose: it is in the README.
const DEMO_PASSWORD = "twiggy-demo-2026";

type PastOrderPlan = { daysAgo: number; words: string; quantity: number };

const DEMO_USERS: { name: string; email: string; diet: string; allergens: string[]; city: string; budget: number; history: PastOrderPlan[] }[] = [
  {
    name: "Asha Rao",
    email: "asha.demo@example.com",
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 500,
    // The same dosa three times makes it her usual.
    history: [
      { daysAgo: 2, words: "masala dosa", quantity: 1 },
      { daysAgo: 4, words: "paneer", quantity: 1 },
      { daysAgo: 6, words: "masala dosa", quantity: 1 },
      { daysAgo: 11, words: "masala dosa", quantity: 1 },
    ],
  },
  {
    name: "Rahul Verma",
    email: "rahul.demo@example.com",
    diet: "nonveg",
    allergens: [],
    city: "Hyderabad",
    budget: 1000,
    history: [
      { daysAgo: 1, words: "chicken biryani", quantity: 2 },
      { daysAgo: 3, words: "fish", quantity: 1 },
      { daysAgo: 8, words: "chicken biryani", quantity: 2 },
    ],
  },
  {
    // No orders: shows Genie for a new customer, and the Jain and gluten rules.
    name: "Meera Shah",
    email: "meera.demo@example.com",
    diet: "jain",
    allergens: ["gluten"],
    city: "Mumbai",
    budget: 400,
    history: [],
  },
];

type DemoUser = typeof users.$inferSelect;

/** The best-rated dish this user may order whose name has all the words, from an open restaurant in their city. */
function pickDish(catalogue: Catalogue, user: DemoUser, words: string): Dish {
  const wanted = words.toLowerCase().split(" ");
  const matches = [...catalogue.dishes.values()].filter((dish) => {
    const restaurant = catalogue.restaurants.get(dish.restaurantId)!;
    return (
      restaurant.city === user.city &&
      restaurant.isOpen &&
      wanted.every((word) => dish.name.toLowerCase().includes(word)) &&
      checkDishForUser(user, dish).allowed
    );
  });
  if (matches.length === 0) throw new Error(`No dish matching "${words}" for ${user.email}`);
  // Sorted by rating, then id, so the same dish is picked on every run.
  return matches.sort((a, b) => b.rating - a.rating || a.id.localeCompare(b.id))[0];
}

async function main() {
  const catalogue = await getCatalogue();
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  for (const demo of DEMO_USERS) {
    const profile = { ...resolveProfile(demo), name: demo.name, email: demo.email, passwordHash, isEval: false };

    // Create the account, or reset it if it is already there.
    const [existing] = await db.select().from(users).where(eq(users.email, demo.email)).limit(1);
    const [user] = existing
      ? await db.update(users).set(profile).where(eq(users.id, existing.id)).returning()
      : await db.insert(users).values(profile).returning();

    // Start from an empty cart and an empty history. Orders point at previews, so orders go first.
    await db.delete(cartItems).where(eq(cartItems.userId, user.id));
    await db.delete(orders).where(eq(orders.userId, user.id));
    await db.delete(orderPreviews).where(eq(orderPreviews.userId, user.id));

    for (const plan of demo.history) {
      const dish = pickDish(catalogue, user, plan.words);
      const restaurant = catalogue.restaurants.get(dish.restaurantId)!;
      const placedAt = new Date(Date.now() - plan.daysAgo * 24 * 60 * 60 * 1000);
      const total = dish.price * plan.quantity;
      const line = { dishId: dish.id, name: dish.name, unitPrice: dish.price, quantity: plan.quantity };
      const timing = { prepMinutes: orderPrepMinutes([dish.prepMinutes]), travelMinutes: travelMinutes(restaurant, user) };

      // The same three rows a real order leaves behind: the summary, the order, its items.
      const previewId = `cnf_${randomBytes(16).toString("hex")}`;
      const orderId = `ord_${randomBytes(8).toString("hex")}`;
      await db.insert(orderPreviews).values({
        id: previewId,
        userId: user.id,
        restaurantId: restaurant.id,
        items: [line],
        total,
        ...timing,
        cartHash: "demo-seed",
        createdAt: placedAt,
        expiresAt: placedAt,
      });
      await db.insert(orders).values({
        id: orderId,
        userId: user.id,
        restaurantId: restaurant.id,
        previewId,
        total,
        ...timing,
        deliveryAddress: user.address,
        placedAt,
      });
      await db.insert(orderItems).values({ orderId, ...line });
    }
    console.log(`${demo.email}: ${existing ? "reset" : "created"}, ${demo.history.length} past orders`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
