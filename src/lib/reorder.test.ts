import { describe, expect, it } from "vitest";

import { AppError } from "./errors";
import { refill } from "./reorder";

const items = [
  { dish_id: "D0001", name: "Masala Dosa", quantity: 2 },
  { dish_id: "D0002", name: "Peanut Chikki", quantity: 1 },
  { dish_id: "D0003", name: "Filter Coffee", quantity: 1 },
];

describe("refill", () => {
  it("adds every dish with its quantity and returns the last cart", async () => {
    const added: [string, number][] = [];
    const result = await refill(items, async (id, quantity) => {
      added.push([id, quantity]);
      return { count: added.length };
    });
    expect(added).toEqual([["D0001", 2], ["D0002", 1], ["D0003", 1]]);
    expect(result).toEqual({ cart: { count: 3 }, left_out: [] });
  });

  it("leaves out a dish the rules refuse, says why, and carries on", async () => {
    const result = await refill(items, async (id) => {
      if (id === "D0002") throw new AppError("ALLERGEN_CONFLICT", "Peanut Chikki contains peanut.");
      return id;
    });
    expect(result.cart).toBe("D0003");
    expect(result.left_out).toEqual([{ dish_id: "D0002", name: "Peanut Chikki", reason: "Peanut Chikki contains peanut." }]);
  });

  it("has no cart when everything is refused", async () => {
    const result = await refill(items, async () => {
      throw new AppError("RESTAURANT_CLOSED", "Closed.");
    });
    expect(result.cart).toBeNull();
    expect(result.left_out).toHaveLength(3);
  });

  it("does not hide a real failure", async () => {
    await expect(refill(items, async () => Promise.reject(new Error("database down")))).rejects.toThrow("database down");
  });
});
