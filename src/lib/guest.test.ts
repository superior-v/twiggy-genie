import { describe, expect, it } from "vitest";

import { guestLimitReached, isGuest, MAX_GUESTS_PER_HOUR } from "./guest";

describe("isGuest", () => {
  it("is a user with no email who was not made by the test endpoint", () => {
    expect(isGuest({ email: null, isEval: false })).toBe(true);
    expect(isGuest({ email: null, isEval: true })).toBe(false); // a test user
    expect(isGuest({ email: "asha@example.com", isEval: false })).toBe(false); // an account
  });
});

describe("guestLimitReached", () => {
  it("stops new guests once the hour's ceiling is reached", () => {
    expect(guestLimitReached(0)).toBe(false);
    expect(guestLimitReached(MAX_GUESTS_PER_HOUR - 1)).toBe(false);
    expect(guestLimitReached(MAX_GUESTS_PER_HOUR)).toBe(true);
  });
});
