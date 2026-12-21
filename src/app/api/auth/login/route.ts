// POST /api/auth/login: check email and password, start a session.

import { eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db/client";
import { users } from "@/db/schema";
import { hashPassword, issueToken, setSessionCookie, verifyPassword } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { publicProfile } from "@/lib/profile";

const LoginInput = z.object({
  email: z.string().max(200),
  password: z.string().max(200),
});

// Checked when the email is unknown, so that case takes as long as a wrong
// password and the response time does not reveal which emails have accounts.
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hashPassword("not a real password"));

export const POST = handle(async (request: Request) => {
  const input = await readJson(request, LoginInput);
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.email, input.email.trim().toLowerCase()))
    .limit(1);

  const passwordOk = await verifyPassword(input.password, user?.passwordHash ?? (await getDummyHash()));
  if (!user || !passwordOk) {
    // One message for both cases: do not say which part was wrong.
    throw new AppError("BAD_CREDENTIALS", "Email or password is incorrect.");
  }

  await setSessionCookie(await issueToken(user.id, "session"));
  return Response.json({ user: publicProfile(user) });
});
