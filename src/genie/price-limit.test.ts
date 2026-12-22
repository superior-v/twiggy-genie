import { describe, expect, it } from "vitest";

import type { ChatMessage } from "./history";
import { amountsTyped, limitInForce, limitToApply, maxTotalOf } from "./price-limit";

const customer = (text: string): ChatMessage => ({ role: "user", parts: [{ type: "text", text }] });
const previews = (...inputs: unknown[]): ChatMessage => ({
  role: "assistant",
  parts: inputs.map((input) => ({ type: "dynamic-tool", toolName: "preview_order", state: "output-available", input, output: {} })),
});
const typed = (...amounts: number[]) => new Set(amounts);

describe("maxTotalOf", () => {
  it("reads a positive number and nothing else", () => {
    expect(maxTotalOf({ max_total: 300 })).toBe(300);
    expect(maxTotalOf({})).toBeUndefined();
    expect(maxTotalOf({ max_total: "300" })).toBeUndefined();
    expect(maxTotalOf({ max_total: 0 })).toBeUndefined();
    expect(maxTotalOf(undefined)).toBeUndefined();
  });
});

describe("amountsTyped", () => {
  it("collects the numbers in the customer's messages only", () => {
    const chat = [customer("something spicy under 300 that arrives in 30 minutes"), previews({ max_total: 999 }), customer("ok, up to ₹1,500")];
    expect([...amountsTyped(chat)]).toEqual([300, 30, 1500]);
  });
});

describe("limitToApply", () => {
  it("accepts a limit the customer typed", () => {
    expect(limitToApply(undefined, 300, typed(300))).toBe(300);
    expect(limitToApply(undefined, undefined, typed(300))).toBeUndefined();
  });

  it("ignores a limit the customer never typed", () => {
    // Eval run 2, intent 22: the model sent the profile budget (500) for "chicken biryani for two".
    expect(limitToApply(undefined, 500, typed())).toBeUndefined();
    expect(limitToApply(undefined, 500, typed(2))).toBeUndefined();
  });

  it("keeps the limit for the rest of the turn", () => {
    // Eval re-run, intent 34: refused at 150, the model tried again without the limit.
    expect(limitToApply(150, undefined, typed(150))).toBe(150);
    expect(limitToApply(150, 500, typed(150))).toBe(150); // an invented higher limit changes nothing
    expect(limitToApply(150, 300, typed(150, 300))).toBe(150); // it cannot go up within the turn
    expect(limitToApply(150, 100, typed(150, 100))).toBe(100); // lower is fine
  });
});

describe("limitInForce", () => {
  it("is empty at the start of a normal turn, whatever earlier turns did", () => {
    const chat = [customer("a dessert under 150"), previews({ max_total: 150 }), customer("yes, the Rs 184 one is fine")];
    expect(limitInForce(chat)).toBeUndefined();
  });

  it("carries the limit when a failed turn is continued", () => {
    const chat = [customer("a dessert under 150"), previews({ max_total: 150 }, {})];
    expect(limitInForce(chat)).toBe(150);
  });

  it("does not carry a limit the customer never typed", () => {
    expect(limitInForce([customer("chicken biryani for two"), previews({ max_total: 500 })])).toBeUndefined();
  });
});
