// The six cities Twiggy delivers in, with a centre point for each.
//
// A user's delivery location defaults to their city's centre. The profile from
// POST /api/eval/token gives only a city, so this is where those users "live".

import type { LatLng } from "./rules";

export const CITY_CENTRES = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Pune: { lat: 18.5204, lng: 73.8567 },
} as const satisfies Record<string, LatLng>;

export type City = keyof typeof CITY_CENTRES;
export const CITIES = Object.keys(CITY_CENTRES) as City[];

// Older or alternative names people still type.
const CITY_ALIASES: Record<string, City> = {
  bangalore: "Bengaluru",
  bombay: "Mumbai",
  "new delhi": "Delhi",
  madras: "Chennai",
};

/** Match what a user typed to one of our cities, ignoring case. Null if we do not deliver there. */
export function findCity(input: string): City | null {
  const wanted = input.trim().toLowerCase();
  const exact = CITIES.find((city) => city.toLowerCase() === wanted);
  return exact ?? CITY_ALIASES[wanted] ?? null;
}
