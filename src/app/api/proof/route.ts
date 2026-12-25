// POST /api/proof: run the safety checks now and return what happened.
// Signed-in users only (a guest counts), so the open internet cannot run it in a loop.

import { requireUser } from "@/lib/auth";
import { handle } from "@/lib/http";
import { runProof } from "@/lib/proof";

export const maxDuration = 60;

export const POST = handle(async (request: Request) => {
  await requireUser(request);
  return Response.json(await runProof());
});
