// Tests for reading the weather. No test here touches the network: the
// fetcher is always a stand-in.

import { beforeEach, describe, expect, it } from "vitest";

import { CITIES } from "./cities";
import { forgetWeather, getCityWeather, previewWeather, readWeather, skyWords, weatherKind, weatherUrl } from "./weather";

const answer = (current: Record<string, unknown>) => ({ latitude: 19.07, longitude: 72.87, timezone: "Asia/Kolkata", current: { time: "2026-12-25T16:00", interval: 900, ...current } });
const clearAt = (temp: number, feels = temp) => answer({ temperature_2m: temp, apparent_temperature: feels, precipitation: 0, weather_code: 0 });
const replyWith = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

beforeEach(() => forgetWeather());

describe("weatherKind", () => {
  it("goes by how it feels: hot from 32, cold up to 20, mild between", () => {
    expect(weatherKind({ feelsLikeC: 32, rainMm: 0, code: 0 })).toBe("hot");
    expect(weatherKind({ feelsLikeC: 31.9, rainMm: 0, code: 1 })).toBe("mild");
    expect(weatherKind({ feelsLikeC: 20.1, rainMm: 0, code: 3 })).toBe("mild");
    expect(weatherKind({ feelsLikeC: 20, rainMm: 0, code: 45 })).toBe("cold");
  });

  it("calls it rainy for drizzle, rain, showers and thunderstorms, whatever the temperature", () => {
    for (const code of [51, 55, 61, 65, 80, 82, 95, 99]) expect(weatherKind({ feelsLikeC: 36, rainMm: 0, code })).toBe("rainy");
    expect(weatherKind({ feelsLikeC: 12, rainMm: 0.4, code: 3 })).toBe("rainy"); // rain measured, even if the code says cloudy
  });
});

describe("readWeather", () => {
  it("reads a temperature, a kind and a summary from Open-Meteo's answer", () => {
    expect(readWeather(clearAt(13.6, 12.1), "Delhi")).toEqual({ kind: "cold", summary: "Clear, 14°C in Delhi", temp_c: 14, preview: false });
    const rain = readWeather(answer({ temperature_2m: 26.2, apparent_temperature: 29, precipitation: 1.2, weather_code: 63 }), "Mumbai");
    expect(rain).toEqual({ kind: "rainy", summary: "Raining, 26°C in Mumbai", temp_c: 26, preview: false });
  });

  it("says Raining when rain was measured but the code is not a rain code", () => {
    expect(readWeather(answer({ temperature_2m: 24, apparent_temperature: 25, precipitation: 0.5, weather_code: 3 }), "Chennai")?.summary).toBe("Raining, 24°C in Chennai");
  });

  it("returns null for anything it does not recognise", () => {
    expect(readWeather({ error: true, reason: "Too many requests" }, "Pune")).toBeNull();
    expect(readWeather(answer({ temperature_2m: "warm" }), "Pune")).toBeNull();
    expect(readWeather(null, "Pune")).toBeNull();
  });

  it("names the sky for the codes Open-Meteo documents", () => {
    expect([0, 1, 2, 3, 45, 53, 63, 81, 96].map(skyWords)).toEqual(["Clear", "Clear", "Partly cloudy", "Cloudy", "Foggy", "Drizzling", "Raining", "Rain showers", "Thunderstorm"]);
  });
});

describe("weatherUrl", () => {
  it("sends a city's centre point and nothing about a person", () => {
    for (const city of CITIES) {
      const url = new URL(weatherUrl(city));
      expect(url.origin + url.pathname).toBe("https://api.open-meteo.com/v1/forecast");
      expect([...url.searchParams.keys()].sort()).toEqual(["current", "latitude", "longitude", "timezone"]);
    }
  });
});

describe("getCityWeather", () => {
  it("asks once and keeps the reading for half an hour", async () => {
    let asked = 0;
    const fetcher = (async () => {
      asked += 1;
      return new Response(JSON.stringify(clearAt(34, 37)));
    }) as unknown as typeof fetch;
    const start = Date.UTC(2026, 11, 25, 8);
    expect((await getCityWeather("Chennai", { fetcher, now: start }))?.kind).toBe("hot");
    await getCityWeather("Chennai", { fetcher, now: start + 29 * 60_000 });
    expect(asked).toBe(1);
    await getCityWeather("Chennai", { fetcher, now: start + 31 * 60_000 });
    expect(asked).toBe(2);
  });

  it("returns null, and does not throw, when the service fails, is slow or talks nonsense", async () => {
    const broken = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    expect(await getCityWeather("Pune", { fetcher: broken })).toBeNull();
    forgetWeather();
    expect(await getCityWeather("Pune", { fetcher: replyWith({ error: true }, 429) })).toBeNull();
    forgetWeather();
    expect(await getCityWeather("Pune", { fetcher: replyWith("<html>busy</html>") })).toBeNull();
  });

  it("does not ask a failing service again for five minutes", async () => {
    let asked = 0;
    const failing = (async () => {
      asked += 1;
      return new Response("busy", { status: 503 });
    }) as unknown as typeof fetch;
    await getCityWeather("Delhi", { fetcher: failing, now: 0 });
    await getCityWeather("Delhi", { fetcher: failing, now: 4 * 60_000 });
    expect(asked).toBe(1);
    await getCityWeather("Delhi", { fetcher: failing, now: 6 * 60_000 });
    expect(asked).toBe(2);
  });

  it("does not keep a caller waiting for a slow service, and keeps the late reading for the next caller", async () => {
    let asked = 0;
    const slow = (async () => {
      asked += 1;
      await new Promise((resolve) => setTimeout(resolve, 120));
      return new Response(JSON.stringify(clearAt(15, 14)));
    }) as unknown as typeof fetch;
    const started = Date.now();
    expect(await getCityWeather("Delhi", { fetcher: slow, waitMs: 20 })).toBeNull(); // went on without the weather
    expect(Date.now() - started).toBeLessThan(100);
    // A second caller in the meantime joins the same request and waits for it.
    expect((await getCityWeather("Delhi", { fetcher: slow, waitMs: 2000 }))?.kind).toBe("cold");
    expect(asked).toBe(1);
    // After that the reading is simply there.
    expect((await getCityWeather("Delhi", { fetcher: slow, waitMs: 0 }))?.summary).toBe("Clear, 15°C in Delhi");
    expect(asked).toBe(1);
  });

  it("asks nothing for a place we do not deliver in", async () => {
    let asked = 0;
    const fetcher = (async () => {
      asked += 1;
      return new Response("{}");
    }) as unknown as typeof fetch;
    expect(await getCityWeather("Kolkata", { fetcher })).toBeNull();
    expect(await getCityWeather("constructor", { fetcher })).toBeNull();
    expect(asked).toBe(0);
  });
});

describe("previewWeather", () => {
  it("is marked as a preview and has no temperature", () => {
    expect(previewWeather("rainy")).toEqual({ kind: "rainy", summary: "If it were raining", temp_c: null, preview: true });
  });
});
