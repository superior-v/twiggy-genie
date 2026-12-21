// POST /api/auth/signup: create an account and sign in.

import { eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db/client";
import { users } from "@/db/schema";
import { hashPassword, issueToken, setSessionCookie } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { ProfileInput, publicProfile, resolveProfile } from "@/lib/profile";

const SignupInput = ProfileInput.extend({
  name: z.string().trim().min(1).max(80),
  email: z.email().max(200),
  password: z.string().min(8, "Use at least 8 characters.").max(200),
});

export const POST = handle(async (request: Request) => {
  const input = await readJson(request, SignupInput);
  const email = input.email.toLowerCase();

  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing.length > 0) {
    throw new AppError("EMAIL_TAKEN", "An account with this email already exists.");
  }

  const [user] = await db
    .insert(users)
    .values({
      ...resolveProfile(input),
      name: input.name,
      email,
      passwordHash: await hashPassword(input.password),
    })
    .returning();

  await setSessionCookie(await issueToken(user.id, "session"));
  return Response.json({ user: publicProfile(user) }, { status: 201 });
});
