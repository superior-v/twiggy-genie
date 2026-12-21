// POST /api/eval/token: the contract endpoint used by the automated tests.
//
// Body: {"diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": [...], "city": "...", "budget": 500}
// Creates a fresh user with that profile and returns {"token": "..."}, which
// works as the MCP bearer token and on the REST API.
//
// The endpoint is open by design: the tests call it without credentials. Users
// made here are marked is_eval and have no email or password.

import { db } from "@/db/client";
import { users } from "@/db/schema";
import { issueToken } from "@/lib/auth";
import { handle, readJson } from "@/lib/http";
import { ProfileInput, resolveProfile } from "@/lib/profile";

export const POST = handle(async (request: Request) => {
  const input = await readJson(request, ProfileInput);
  const [user] = await db
    .insert(users)
    .values({ ...resolveProfile(input), name: "Eval user", isEval: true })
    .returning({ id: users.id });
  const token = await issueToken(user.id, "eval");
  return Response.json({ token }, { status: 201 });
});
