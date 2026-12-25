// GET /api/suggestions: a few dishes that suit the time of day in India right
// now and the weather in the user's city, and that the signed-in user can order
// (city, diet, allergens, budget).
//
// GET /api/suggestions?weather=rainy (or hot, cold, mild) is a preview: what
// the picks would be in that weather. It looks nothing up.

import { requireUser } from "@/lib/auth";
import { handle } from "@/lib/http";
import { getSuggestions } from "@/lib/suggestions";
import { WEATHER_KINDS } from "@/lib/weather";

export const GET = handle(async (request: Request) => {
  const user = await requireUser(request);
  const asked = new URL(request.url).searchParams.get("weather");
  const asIf = WEATHER_KINDS.find((kind) => kind === asked) ?? null; // anything else means the real weather
  // The start screen shows these beside the chat, so it can wait a little longer for the weather than Genie can.
  return Response.json(await getSuggestions(user, { asIf, weatherWaitMs: 4000 }));
});
