import { describe, expect, it } from "vitest";

import type { User } from "./auth";
import { buildCatalogue, type Dish, type Restaurant } from "./catalogue";
import { cleanGuestName, GROUP_OPEN_HOURS, groupIsOpen, groupView, mergePicks, splitBill } from "./group-orders";

const restaurant = { id: "R001", name: "Test Kitchen", cuisine: "North Indian", city: "Pune", isOpen: true } as Restaurant;
const dish = (id: string, name: string, price: number, vegType: string, allergens: string[]) =>
  ({ id, restaurantId: "R001", name, price, vegType, jainFriendly: false, allergens, spiceLevel: 2, rating: 4, prepMinutes: 15 }) as unknown as Dish;
const catalogue = buildCatalogue(
  [restaurant],
  [dish("D0001", "Paneer Tikka", 200, "veg", ["dairy"]), dish("D0002", "Peanut Chaat", 80, "veg", ["peanut"]), dish("D0003", "Chicken Curry", 250, "nonveg", [])],
);
const host = { id: "host-1", name: "Asha Rao", diet: "veg", allergens: ["peanut"] } as unknown as User;
const created = new Date("2026-12-24T10:00:00Z");
const group = { id: "g1", code: "abc", hostId: "host-1", restaurantId: "R001", createdAt: created, closedAt: null };
const items = [
  { id: "i1", guestName: "Ravi", guestKey: "key-ravi", dishId: "D0001", quantity: 1 },
  { id: "i2", guestName: "Meera", guestKey: "key-meera", dishId: "D0001", quantity: 2 },
];
const soon = new Date("2026-12-24T11:00:00Z");

describe("groupIsOpen", () => {
  it("is open for a day, then closes by itself", () => {
    expect(groupIsOpen(group, soon)).toBe(true);
    expect(groupIsOpen(group, new Date(created.getTime() + GROUP_OPEN_HOURS * 3_600_000))).toBe(false);
  });
  it("is closed once the host has moved it to the cart", () => {
    expect(groupIsOpen({ ...group, closedAt: soon }, soon)).toBe(false);
  });
});

describe("cleanGuestName", () => {
  it("trims, joins spaces, drops control characters and caps the length", () => {
    expect(cleanGuestName("  Ravi \n  Kumar ")).toBe("Ravi Kumar");
    expect(cleanGuestName("x".repeat(80))).toHaveLength(30);
    expect(cleanGuestName(" \t ")).toBe("");
  });
});

describe("mergePicks", () => {
  it("adds up the same dish picked by different friends", () => {
    expect(mergePicks([...items, { dishId: "D0003", quantity: 1 }])).toEqual([
      { dishId: "D0001", quantity: 3 },
      { dishId: "D0003", quantity: 1 },
    ]);
  });
});

describe("splitBill", () => {
  const lines = [
    { guestKey: "key-ravi", guestName: "Ravi", quantity: 1, lineTotal: 200 },
    { guestKey: "key-meera", guestName: "Meera", quantity: 2, lineTotal: 400 },
    { guestKey: "key-ravi", guestName: "Ravi", quantity: 1, lineTotal: 250 },
    { guestKey: "key-ravi-2", guestName: "Ravi", quantity: 1, lineTotal: 80 },
  ];

  it("gives one line per person, adding up their dishes", () => {
    expect(splitBill(lines, null)).toEqual([
      { name: "Ravi", dishes: 2, amount: 450, is_you: false },
      { name: "Meera", dishes: 2, amount: 400, is_you: false },
      { name: "Ravi", dishes: 1, amount: 80, is_you: false }, // another Ravi, on another phone
    ]);
  });

  it("adds up to the total and marks the viewer's own line", () => {
    const shares = splitBill(lines, "key-meera");
    expect(shares.reduce((sum, share) => sum + share.amount, 0)).toBe(930);
    expect(shares.filter((share) => share.is_you).map((share) => share.name)).toEqual(["Meera"]);
  });
});

describe("groupView", () => {
  const base = { group, host, items, catalogue, now: soon };

  it("totals the list and names who picked what", () => {
    const view = groupView({ ...base, viewerIsHost: false, viewerKey: null });
    expect(view.total).toBe(600);
    expect(view.item_count).toBe(3);
    expect(view.items.map((line) => line.guest_name)).toEqual(["Ravi", "Meera"]);
    expect(view.host_name).toBe("Asha");
    expect(view.shares.map((share) => [share.name, share.amount])).toEqual([["Ravi", 200], ["Meera", 400]]);
  });

  it("marks dishes the host cannot have as not available, without a reason", () => {
    const view = groupView({ ...base, viewerIsHost: false, viewerKey: null });
    expect(view.menu.map((entry) => [entry.dish_id, entry.available])).toEqual([
      ["D0001", true],
      ["D0002", false], // peanut: the host's allergen
      ["D0003", false], // not vegetarian
    ]);
    expect(JSON.stringify(view)).not.toMatch(/peanut"|allergen|diet/i);
  });

  it("lets a friend remove only their own pick, and the host any", () => {
    const asRavi = groupView({ ...base, viewerIsHost: false, viewerKey: "key-ravi" });
    expect(asRavi.items.map((line) => line.can_remove)).toEqual([true, false]);
    const asHost = groupView({ ...base, viewerIsHost: true, viewerKey: null });
    expect(asHost.items.map((line) => line.can_remove)).toEqual([true, true]);
  });

  it("never gives out the guest keys", () => {
    expect(JSON.stringify(groupView({ ...base, viewerIsHost: true, viewerKey: null }))).not.toContain("key-");
  });
});
