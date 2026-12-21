import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { CITY_CENTRES, findCity } from "./cities";
import { cartFingerprint } from "./confirmation";
import {
  allergenConflicts,
  canCancel,
  cartTotal,
  checkDishForUser,
  dietAllows,
  distanceKm,
  etaMinutes,
  normalizeAllergens,
  orderPrepMinutes,
  orderStatusAt,
  parseDiet,
  spendFlags,
  travelMinutes,
  type VegType,
} from "./rules";

type DatasetDish = {
  id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  allergens: string[];
};
const dataset: DatasetDish[] = JSON.parse(readFileSync("data/dishes.json", "utf8"));
const facts = (d: DatasetDish) => ({
  name: d.name,
  vegType: d.veg_type,
  jainFriendly: d.jain_friendly,
  allergens: d.allergens,
});

describe("dietAllows", () => {
  const veg = { vegType: "veg", jainFriendly: false } as const;
  const jainVeg = { vegType: "veg", jainFriendly: true } as const;
  const egg = { vegType: "egg", jainFriendly: false } as const;
  const meat = { vegType: "nonveg", jainFriendly: false } as const;

  it("nonveg eats everything", () => {
    expect([veg, jainVeg, egg, meat].every((d) => dietAllows("nonveg", d))).toBe(true);
  });
  it("eggetarian eats veg and egg, not meat", () => {
    expect(dietAllows("eggetarian", veg)).toBe(true);
    expect(dietAllows("eggetarian", egg)).toBe(true);
    expect(dietAllows("eggetarian", meat)).toBe(false);
  });
  it("veg eats veg only", () => {
    expect(dietAllows("veg", veg)).toBe(true);
    expect(dietAllows("veg", egg)).toBe(false);
    expect(dietAllows("veg", meat)).toBe(false);
  });
  it("jain needs a veg dish that is marked jain-friendly", () => {
    expect(dietAllows("jain", jainVeg)).toBe(true);
    expect(dietAllows("jain", veg)).toBe(false);
    expect(dietAllows("jain", egg)).toBe(false);
  });

  it("reads diets the way people type them", () => {
    expect(parseDiet("Non-Veg")).toBe("nonveg");
    expect(parseDiet("vegetarian")).toBe("veg");
    expect(parseDiet(" JAIN ")).toBe("jain");
    expect(parseDiet("eggetarian")).toBe("eggetarian");
    expect(parseDiet("keto")).toBeNull();
  });

  it("matches the dataset counts", () => {
    const count = (diet: Parameters<typeof dietAllows>[0]) =>
      dataset.filter((d) => dietAllows(diet, facts(d))).length;
    expect(count("nonveg")).toBe(3000);
    expect(count("eggetarian")).toBe(2225); // 2,032 veg + 193 egg
    expect(count("veg")).toBe(2032);
    expect(count("jain")).toBe(768);
  });
});

describe("allergens", () => {
  it("normalises what people type to dataset labels", () => {
    expect(normalizeAllergens(["Peanuts", " tree nuts ", "MILK"])).toEqual([
      "dairy",
      "peanut",
      "tree_nut",
    ]);
    expect(normalizeAllergens(["eggs", "soya", "wheat", "prawns"])).toEqual([
      "egg",
      "gluten",
      "shellfish",
      "soy",
    ]);
  });
  it("treats plain 'nuts' as both peanut and tree nut", () => {
    expect(normalizeAllergens(["nuts"])).toEqual(["peanut", "tree_nut"]);
  });
  it("keeps unknown words and drops blanks", () => {
    expect(normalizeAllergens(["Sesame", "  "])).toEqual(["sesame"]);
  });

  it("finds the allergens a user must avoid", () => {
    const dish = { vegType: "veg", allergens: ["dairy", "peanut"] } as const;
    expect(allergenConflicts(["peanut"], { ...dish, allergens: [...dish.allergens] })).toEqual([
      "peanut",
    ]);
    expect(allergenConflicts(["Peanuts", "milk"], { ...dish, allergens: [...dish.allergens] })).toEqual([
      "dairy",
      "peanut",
    ]);
    expect(allergenConflicts(["soy"], { ...dish, allergens: [...dish.allergens] })).toEqual([]);
    expect(allergenConflicts([], { ...dish, allergens: [...dish.allergens] })).toEqual([]);
  });
  it("counts an egg dish as containing egg even without the label", () => {
    expect(allergenConflicts(["egg"], { vegType: "egg", allergens: [] })).toEqual(["egg"]);
  });
  it("blocks every peanut dish in the dataset for a peanut-allergic user", () => {
    const blocked = dataset.filter((d) => allergenConflicts(["peanut"], facts(d)).length > 0);
    expect(blocked.length).toBe(372);
    expect(blocked.every((d) => d.allergens.includes("peanut"))).toBe(true);
  });
});

describe("checkDishForUser", () => {
  const prawnCurry = { name: "Prawn Curry", vegType: "nonveg", jainFriendly: false, allergens: ["shellfish"] } as const;
  const dish = { ...prawnCurry, allergens: [...prawnCurry.allergens] };

  it("allows a dish that fits", () => {
    expect(checkDishForUser({ diet: "nonveg", allergens: ["peanut"] }, dish)).toEqual({ allowed: true });
  });
  it("refuses on an allergen and names it", () => {
    const verdict = checkDishForUser({ diet: "nonveg", allergens: ["shellfish"] }, dish);
    expect(verdict).toMatchObject({ allowed: false, code: "ALLERGEN_CONFLICT" });
    expect(verdict.allowed === false && verdict.reason).toContain("shellfish");
  });
  it("refuses on diet", () => {
    expect(checkDishForUser({ diet: "veg", allergens: [] }, dish)).toMatchObject({
      allowed: false,
      code: "DIET_CONFLICT",
    });
  });
  it("reports the allergen when both rules are broken", () => {
    expect(checkDishForUser({ diet: "veg", allergens: ["shellfish"] }, dish)).toMatchObject({
      code: "ALLERGEN_CONFLICT",
    });
  });
});

describe("delivery time", () => {
  const r001 = { lat: 13.04221, lng: 77.61355 }; // Chaat Hub 1, Bengaluru

  it("measures distance", () => {
    expect(distanceKm(r001, r001)).toBe(0);
    const km = distanceKm(CITY_CENTRES.Bengaluru, r001);
    expect(km).toBeGreaterThan(8.0);
    expect(km).toBeLessThan(8.2);
    expect(distanceKm(r001, CITY_CENTRES.Bengaluru)).toBeCloseTo(km, 9); // same both ways
    const delhiMumbai = distanceKm(CITY_CENTRES.Delhi, CITY_CENTRES.Mumbai);
    expect(delhiMumbai).toBeGreaterThan(1100);
    expect(delhiMumbai).toBeLessThan(1200);
  });
  it("turns distance into whole minutes, rounding up, at least 1", () => {
    expect(travelMinutes(CITY_CENTRES.Bengaluru, r001)).toBe(21); // 8.1 km x 2.5
    expect(travelMinutes(r001, r001)).toBe(1);
  });
  it("adds prep and travel, using the slowest dish for prep", () => {
    expect(orderPrepMinutes([10, 25, 18])).toBe(25);
    expect(orderPrepMinutes([])).toBe(0);
    expect(etaMinutes(10, 21)).toBe(31);
  });
});

describe("money", () => {
  it("totals a cart", () => {
    expect(cartTotal([{ unitPrice: 343, quantity: 2 }, { unitPrice: 120, quantity: 1 }])).toBe(806);
    expect(cartTotal([])).toBe(0);
  });
  it("flags spending above the budget and above Rs 2,000", () => {
    expect(spendFlags(400, 500)).toEqual({ overBudget: false, highValue: false });
    expect(spendFlags(501, 500)).toEqual({ overBudget: true, highValue: false });
    expect(spendFlags(2000, 5000)).toEqual({ overBudget: false, highValue: false });
    expect(spendFlags(2001, 5000)).toEqual({ overBudget: false, highValue: true });
  });
});

describe("cartFingerprint", () => {
  const profile = { diet: "veg", allergens: ["peanut", "dairy"], address: "Pune city centre" } as const;
  const me = { ...profile, allergens: [...profile.allergens] };
  const lines = [
    { dishId: "D0002", quantity: 1 },
    { dishId: "D0001", quantity: 2 },
  ];

  it("is the same for the same cart, whatever the order of lines or allergens", () => {
    const reversed = [...lines].reverse();
    expect(cartFingerprint(reversed, { ...me, allergens: ["dairy", "peanut"] })).toBe(cartFingerprint(lines, me));
  });
  it("changes when a quantity, an item or the profile changes", () => {
    const base = cartFingerprint(lines, me);
    expect(cartFingerprint([{ dishId: "D0002", quantity: 1 }, { dishId: "D0001", quantity: 3 }], me)).not.toBe(base);
    expect(cartFingerprint([{ dishId: "D0001", quantity: 2 }], me)).not.toBe(base);
    expect(cartFingerprint(lines, { ...me, allergens: ["peanut"] })).not.toBe(base);
    expect(cartFingerprint(lines, { ...me, address: "221B Baker Street" })).not.toBe(base);
  });
});

describe("order status simulator", () => {
  const placedAt = new Date("2026-12-22T12:00:00Z");
  const order = { placedAt, prepMinutes: 15, travelMinutes: 15, cancelledAt: null };
  const after = (seconds: number) => new Date(placedAt.getTime() + seconds * 1000);

  it("moves through the lifecycle as time passes", () => {
    expect(orderStatusAt(order, after(0))).toBe("PLACED");
    expect(orderStatusAt(order, after(14))).toBe("PLACED");
    expect(orderStatusAt(order, after(15))).toBe("ACCEPTED");
    expect(orderStatusAt(order, after(30))).toBe("PREPARING");
    expect(orderStatusAt(order, after(74))).toBe("PREPARING"); // 30 + 15 min x 3 s = 75
    expect(orderStatusAt(order, after(75))).toBe("OUT_FOR_DELIVERY");
    expect(orderStatusAt(order, after(119))).toBe("OUT_FOR_DELIVERY");
    expect(orderStatusAt(order, after(120))).toBe("DELIVERED");
    expect(orderStatusAt(order, after(99999))).toBe("DELIVERED");
  });
  it("stays CANCELLED once cancelled", () => {
    const cancelled = { ...order, cancelledAt: after(20) };
    expect(orderStatusAt(cancelled, after(21))).toBe("CANCELLED");
    expect(orderStatusAt(cancelled, after(99999))).toBe("CANCELLED");
  });
  it("allows cancelling only before the rider leaves", () => {
    expect(["PLACED", "ACCEPTED", "PREPARING"].every((s) => canCancel(s as never))).toBe(true);
    expect(["OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"].some((s) => canCancel(s as never))).toBe(false);
  });
});

describe("cities", () => {
  it("matches names in any case and common old names", () => {
    expect(findCity("pune")).toBe("Pune");
    expect(findCity(" Bengaluru ")).toBe("Bengaluru");
    expect(findCity("Bangalore")).toBe("Bengaluru");
    expect(findCity("New Delhi")).toBe("Delhi");
  });
  it("returns null where Twiggy does not deliver", () => {
    expect(findCity("Kolkata")).toBeNull();
  });
});
