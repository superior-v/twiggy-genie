import { describe, expect, it } from "vitest";

import { quickReplies, type ChatSituation } from "./quick-replies";

const start: ChatSituation = { waitingForYes: false, cartCount: 0, lastTurn: null, hasUsual: false };

describe("quickReplies", () => {
  it("offers nothing while an order summary waits for yes or no", () => {
    expect(quickReplies({ ...start, waitingForYes: true, cartCount: 2 })).toEqual([]);
  });

  it("offers tracking right after an order is placed", () => {
    expect(quickReplies({ ...start, lastTurn: "placed" })).toEqual(["Where is my order?"]);
  });

  it("offers the order summary when the cart has dishes", () => {
    expect(quickReplies({ ...start, cartCount: 1 })[0]).toBe("Show me the order summary");
  });

  it("offers the usual only to someone who has one", () => {
    expect(quickReplies({ ...start, hasUsual: true })).toContain("My usual, please");
    expect(quickReplies(start)).toEqual(["What do you recommend?"]);
  });

  it("never offers more than three", () => {
    for (const cartCount of [0, 1, 5]) expect(quickReplies({ ...start, cartCount, hasUsual: true }).length).toBeLessThanOrEqual(3);
  });
});
