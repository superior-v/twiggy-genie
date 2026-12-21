// GET /api/restaurants: search the restaurants that deliver to the signed-in user.
//
// Query parameters (all optional): q, cuisine, veg_only, max_price, min_rating,
// max_eta_minutes, min_spice_level, max_spice_level, include_closed, limit.
// Example: /api/restaurants?q=biryani&max_price=300&max_eta_minutes=30

import { requireUser } from "@/lib/auth";
import { searchRestaurants, SearchFilters } from "@/lib/catalogue";
import { handle } from "@/lib/http";

function filtersFromQuery(params: URLSearchParams) {
  const text = (key: string) => params.get(key) ?? undefined;
  const number = (key: string) => (params.has(key) ? Number(params.get(key)) : undefined);
  const flag = (key: string) =>
    params.has(key) ? ["1", "true", "yes"].includes(params.get(key)!.toLowerCase()) : undefined;
  // SearchFilters.parse rejects anything that is not a sensible value (NaN included).
  return SearchFilters.parse({
    query: text("q") ?? text("query"),
    cuisine: text("cuisine"),
    veg_only: flag("veg_only"),
    max_price: number("max_price"),
    min_rating: number("min_rating"),
    max_eta_minutes: number("max_eta_minutes"),
    min_spice_level: number("min_spice_level"),
    max_spice_level: number("max_spice_level"),
    include_closed: flag("include_closed"),
    limit: number("limit"),
  });
}

export const GET = handle(async (request: Request) => {
  const user = await requireUser(request);
  const filters = filtersFromQuery(new URL(request.url).searchParams);
  return Response.json(await searchRestaurants(user, filters));
});
