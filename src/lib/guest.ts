// Guest accounts: "try it without signing up".
//
// A guest is a real user row with a sample profile and no email or password.
// Everything a guest does goes through the same rules as anyone else; the only
// differences are how the account starts (one click) and how it ends (logging
// out deletes it, with its cart, orders and tokens).

import { and, eq, gt, isNull, sql } from "drizzle-orm";

import { db } from "../db/client";
import { users } from "../db/schema";

import type { User } from "./auth";
import { AppError } from "./errors";
import { isGuest, resolveProfile } from "./profile";

export { isGuest };

/** A profile that shows the rules at work: a vegetarian with a peanut allergy. The guest can change it. */
export const GUEST_PROFILE = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 };
export const GUEST_NAME = "Guest";

/** The endpoint is open, so there is a ceiling on how many guests one hour may create. */
export const MAX_GUESTS_PER_HOUR = 120;

export function guestLimitReached(createdInTheLastHour: number): boolean {
  return createdInTheLastHour >= MAX_GUESTS_PER_HOUR;
}

export async function createGuest(now = new Date()): Promise<User> {
  const anHourAgo = new Date(now.getTime() - 3_600_000);
  const [recent] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(users)
    .where(and(isNull(users.email), eq(users.isEval, false), gt(users.createdAt, anHourAgo)));
  if (guestLimitReached(recent.n)) {
    throw new AppError("TOO_MANY_REQUESTS", "Too many guest sessions were started in the last hour. Create an account instead, or try again later.");
  }
  const [guest] = await db
    .insert(users)
    .values({ ...resolveProfile({ ...GUEST_PROFILE }), name: GUEST_NAME })
    .returning();
  return guest;
}

/** Logging out as a guest removes the account. The cart, orders and tokens go with it (cascade). */
export async function deleteGuest(user: User): Promise<void> {
  if (!isGuest(user)) return;
  await db.delete(users).where(eq(users.id, user.id));
}
