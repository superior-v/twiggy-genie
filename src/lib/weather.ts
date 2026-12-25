// The weather in a city, for suggestions.
//
// "What should I eat?" also depends on the weather: something hot and fried
// when it rains, something light on a hot day. The server asks Open-Meteo
// (free, no key) for the current weather at the city's centre point. Only that
// point is sent: nothing about a user, not even their own address.
//
// The weather is a nice-to-have. If the service is slow, down or answers with
// something unexpected, getCityWeather returns null and the suggestions fall
// back to the time of day alone.

import { z } from "zod";

import { CITY_CENTRES, type City } from "./cities";

export const WEATHER_KINDS = ["rainy", "hot", "cold", "mild"] as const;
export type WeatherKind = (typeof WEATHER_KINDS)[number];

export type Weather = {
  kind: WeatherKind;
  summary: string; // "Raining, 22°C in Mumbai"
  temp_c: number | null; // null for a preview
  preview: boolean; // true when someone asked "what if it rained?", so no real reading is behind it
};

// What counts as hot or cold is how it feels, not the thermometer alone.
const HOT_FROM_C = 32;
const COLD_UP_TO_C = 20;
const WET_FROM_MM = 0.1;

// WMO weather codes that mean water is falling: drizzle 51-57, rain 61-67, showers 80-82, thunderstorm 95-99.
const isWetCode = (code: number) => (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95 && code <= 99);

/** Rain wins over temperature: a hot rainy evening is still a rainy evening. */
export function weatherKind(reading: { feelsLikeC: number; rainMm: number; code: number }): WeatherKind {
  if (isWetCode(reading.code) || reading.rainMm >= WET_FROM_MM) return "rainy";
  if (reading.feelsLikeC >= HOT_FROM_C) return "hot";
  if (reading.feelsLikeC <= COLD_UP_TO_C) return "cold";
  return "mild";
}

/** A WMO weather code in a word or two. */
export function skyWords(code: number): string {
  if (code >= 95 && code <= 99) return "Thunderstorm";
  if (code >= 80 && code <= 82) return "Rain showers";
  if (code >= 61 && code <= 67) return "Raining";
  if (code >= 51 && code <= 57) return "Drizzling";
  if (code === 45 || code === 48) return "Foggy";
  if (code === 3) return "Cloudy";
  if (code === 2) return "Partly cloudy";
  return "Clear";
}

// The part of Open-Meteo's answer that is used. Anything else in it is ignored.
const Reading = z.object({
  current: z.object({
    temperature_2m: z.number(),
    apparent_temperature: z.number(),
    precipitation: z.number(),
    weather_code: z.number(),
  }),
});

/** Turn Open-Meteo's answer into a Weather, or null if it is not what we expect. */
export function readWeather(json: unknown, city: string): Weather | null {
  const parsed = Reading.safeParse(json);
  if (!parsed.success) return null;
  const now = parsed.data.current;
  const kind = weatherKind({ feelsLikeC: now.apparent_temperature, rainMm: now.precipitation, code: now.weather_code });
  const sky = kind === "rainy" && !isWetCode(now.weather_code) ? "Raining" : skyWords(now.weather_code);
  const temp = Math.round(now.temperature_2m);
  return { kind, summary: `${sky}, ${temp}°C in ${city}`, temp_c: temp, preview: false };
}

const PREVIEW_WORDS: Record<WeatherKind, string> = {
  rainy: "If it were raining",
  hot: "If it were a hot day",
  cold: "If it were a cold day",
  mild: "If the weather were mild",
};

/** A pretend weather, for "show me what you would pick if it rained". */
export function previewWeather(kind: WeatherKind): Weather {
  return { kind, summary: PREVIEW_WORDS[kind], temp_c: null, preview: true };
}

/** The address asked for one city. It carries the city's centre point and nothing else. */
export function weatherUrl(city: City): string {
  const { lat, lng } = CITY_CENTRES[city];
  const query = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lng),
    current: "temperature_2m,apparent_temperature,precipitation,weather_code",
    timezone: "Asia/Kolkata",
  });
  return `https://api.open-meteo.com/v1/forecast?${query}`;
}

// Weather changes slowly, and the free service asks callers to go easy: one
// reading per city is kept for half an hour. A failure is remembered for five
// minutes, so a service that is down is not asked again on every request.
const FRESH_MS = 30 * 60_000;
const RETRY_AFTER_MS = 5 * 60_000;

// Two different limits. The request itself may take a while (the first
// connection to the service takes about two seconds), but nobody should wait
// that long for a nice-to-have: a caller waits WAIT_MS at most and then goes on
// without the weather. The request carries on, and its reading is kept for the
// next caller.
const REQUEST_TIMEOUT_MS = 8000;
export const WAIT_MS = 1500;

const kept = new Map<string, { at: number; weather: Weather | null }>();
const asking = new Map<string, Promise<Weather | null>>(); // one request per city at a time

async function ask(city: City, fetcher: typeof fetch): Promise<Weather | null> {
  try {
    const reply = await fetcher(weatherUrl(city), { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), cache: "no-store" });
    return reply.ok ? readWeather(await reply.json(), city) : null;
  } catch {
    return null; // slow, down or unreachable: no weather this time
  }
}

/** The promise's answer, or null if it takes longer than this. */
function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    void promise.then((value) => {
      clearTimeout(timer);
      resolve(value);
    });
  });
}

type Options = { waitMs?: number; fetcher?: typeof fetch; now?: number };

/** The weather in one of our cities right now, or null when it cannot be had in time. Never throws. */
export async function getCityWeather(city: string, { waitMs = WAIT_MS, fetcher = fetch, now = Date.now() }: Options = {}): Promise<Weather | null> {
  if (!Object.hasOwn(CITY_CENTRES, city)) return null;
  const last = kept.get(city);
  if (last && now - last.at < (last.weather ? FRESH_MS : RETRY_AFTER_MS)) return last.weather;

  let request = asking.get(city);
  if (!request) {
    request = ask(city as City, fetcher).then((weather) => {
      kept.set(city, { at: now, weather });
      asking.delete(city);
      return weather;
    });
    asking.set(city, request);
  }
  return within(request, waitMs);
}

/** Forget every kept reading. Only the tests need this. */
export function forgetWeather(): void {
  kept.clear();
  asking.clear();
}
