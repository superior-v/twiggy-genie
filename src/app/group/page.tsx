"use client";

// Start a group order: pick a restaurant, get a link to send to friends.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { LoadingGenie } from "@/components/genie/loading";
import type { GroupOrder } from "@/components/group-types";
import { api, type Profile } from "@/lib/api-client";

type Place = { restaurant_id: string; name: string; cuisine: string; rating: number; travel_minutes: number };

export default function StartGroupOrderPage() {
  const router = useRouter();
  const [user, setUser] = useState<Profile | null>(null);
  const [open, setOpen] = useState<GroupOrder | null>(null);
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function search(words: string) {
    setBusy(true);
    const result = await api<{ restaurants: Place[] }>(`/api/restaurants?limit=12${words ? `&q=${encodeURIComponent(words)}` : ""}`);
    setBusy(false);
    if (result.ok) setPlaces(result.data.restaurants);
    else setProblem(result.message);
  }

  // Needs a login: the group order ends up in the host's cart.
  useEffect(() => {
    api<{ user: Profile }>("/api/me").then((result) => {
      if (!result.ok) return router.replace("/login");
      setUser(result.data.user);
      void api<{ group_order: GroupOrder | null }>("/api/group-orders").then((mine) => {
        if (mine.ok) setOpen(mine.data.group_order);
      });
      void search("");
    });
  }, [router]);

  async function start(restaurantId: string) {
    setProblem(null);
    setBusy(true);
    const result = await api<GroupOrder>("/api/group-orders", { body: { restaurant_id: restaurantId } });
    setBusy(false);
    if (result.ok) router.push(`/group/${result.data.code}`);
    else setProblem(result.message);
  }

  if (!user) return <LoadingGenie />;

  return (
    <div className="mx-auto w-full max-w-2xl py-2">
      <h1 className="text-2xl font-bold tracking-tight">Order with friends</h1>
      <p className="mt-2 text-sm leading-6 text-stone-600">
        Pick a restaurant and send the link. Friends add what they want without an account. You then move the list to
        your cart and place the order yourself, so your diet, allergens and budget checks still apply.
      </p>

      {open && (
        <p className="notice-ok mt-6">
          You have a group order open at {open.restaurant.name} with {open.item_count} {open.item_count === 1 ? "dish" : "dishes"}.{" "}
          <Link href={`/group/${open.code}`} className="font-semibold underline underline-offset-2">
            Open it
          </Link>
          . Starting another closes this one.
        </p>
      )}

      <form
        className="mt-6 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void search(query.trim());
        }}
      >
        <input
          className="h-11 min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 text-base outline-none placeholder:text-stone-400 focus:border-stone-900 focus:ring-1 focus:ring-stone-900"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={`Dish or restaurant in ${user.city}`}
          aria-label="Search restaurants"
        />
        <button type="submit" className="btn btn-quiet h-11" disabled={busy}>
          Search
        </button>
      </form>

      {problem && (
        <p role="alert" className="notice-error mt-4">
          {problem}
        </p>
      )}

      <ul className="mt-4 divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
        {places === null ? (
          <li className="p-4 text-sm text-stone-500">Loading restaurants…</li>
        ) : places.length === 0 ? (
          <li className="p-4 text-sm text-stone-500">No open restaurant matches. Try other words.</li>
        ) : (
          places.map((place) => (
            <li key={place.restaurant_id} className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{place.name}</p>
                <p className="text-xs text-stone-500">
                  {place.cuisine} · rated {place.rating} · about {place.travel_minutes} min away
                </p>
              </div>
              <button type="button" className="btn btn-quiet btn-sm shrink-0" disabled={busy} onClick={() => void start(place.restaurant_id)}>
                Start here
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}
