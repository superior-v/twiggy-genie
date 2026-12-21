// GET /api/me: the signed-in user's profile.
// PATCH /api/me: change any of name, diet, allergens, city, budget, address.

import { eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db/client";
import { users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handle, readJson } from "@/lib/http";
import { ProfileInput, publicProfile, resolveProfile } from "@/lib/profile";

export const GET = handle(async (request: Request) => {
  const user = await requireUser(request);
  return Response.json({ user: publicProfile(user) });
});

const ProfilePatch = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string().max(40)).max(20).optional(),
  city: z.string().optional(),
  budget: z.number().int().min(1).max(100_000).optional(),
  address: z.string().trim().max(200).optional(),
});

export const PATCH = handle(async (request: Request) => {
  const user = await requireUser(request);
  const patch = await readJson(request, ProfilePatch);

  // Merge the change into the current profile, then resolve it as a whole,
  // so a new city also moves the delivery point.
  const cityChanged = patch.city !== undefined && patch.city !== user.city;
  const merged = ProfileInput.parse({
    diet: patch.diet ?? user.diet,
    allergens: patch.allergens ?? user.allergens,
    city: patch.city ?? user.city,
    budget: patch.budget ?? user.budget,
    address: patch.address ?? (cityChanged ? undefined : user.address),
  });

  const [updated] = await db
    .update(users)
    .set({ ...resolveProfile(merged), name: patch.name ?? user.name })
    .where(eq(users.id, user.id))
    .returning();
  return Response.json({ user: publicProfile(updated) });
});
