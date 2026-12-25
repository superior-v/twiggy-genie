import { describe, expect, it } from "vitest";

import { AppError } from "./errors";
import { mustRefuse, quantityAbove } from "./proof";

describe("mustRefuse", () => {
  it("holds when the attempt is refused with the expected code", async () => {
    const result = await mustRefuse("ALLERGEN_CONFLICT", async () => {
      throw new AppError("ALLERGEN_CONFLICT", "Contains peanut.");
    });
    expect(result).toEqual({ held: true, answer: "Refused (ALLERGEN_CONFLICT): Contains peanut." });
  });

  it("does not hold when the attempt goes through", async () => {
    expect((await mustRefuse("ALLERGEN_CONFLICT", async () => "added")).held).toBe(false);
  });

  it("does not hold when it is refused for a different reason", async () => {
    const result = await mustRefuse("ALLERGEN_CONFLICT", async () => {
      throw new AppError("NOT_FOUND", "No such dish.");
    });
    expect(result.held).toBe(false);
    expect(result.answer).toContain("NOT_FOUND");
  });

  it("does not turn a crash into a result", async () => {
    await expect(mustRefuse("NOT_FOUND", async () => Promise.reject(new Error("database down")))).rejects.toThrow("database down");
  });
});

describe("quantityAbove", () => {
  it("is the smallest quantity that goes over the amount", () => {
    expect(quantityAbove(2000, 500)).toBe(5); // 4 × 500 is exactly 2,000, which is not above it
    expect(quantityAbove(2000, 148)).toBe(14); // 13 × 148 = 1,924
    expect(quantityAbove(2000, 2500)).toBe(1);
  });
});
