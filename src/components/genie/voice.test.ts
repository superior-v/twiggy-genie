import { describe, expect, it } from "vitest";

import { speakableText } from "./voice";

describe("speakableText", () => {
  it("reads money as rupees", () => {
    expect(speakableText("Total: Rs 286.")).toBe("Total: 286 rupees.");
    expect(speakableText("That is ₹2,280, above ₹2,000.")).toBe("That is 2,280 rupees, above 2,000 rupees.");
  });

  it("drops markdown signs and list bullets", () => {
    expect(speakableText("**Grill Co 43**\n- 1 x Dal Makhani\n- 2 × Jeera Rice")).toBe("Grill Co 43\n1 Dal Makhani\n2 Jeera Rice");
    expect(speakableText("1. Kadai Paneer\n2. Chilli Paneer")).toBe("Kadai Paneer\nChilli Paneer");
  });

  it("does not read out order ids", () => {
    expect(speakableText("Your order has been placed!\nOrder ID: ord_76a980f1c37f95d3\nAbout 32 minutes.")).toBe(
      "Your order has been placed!\n\nAbout 32 minutes.".replace("\n\n", "\n"),
    );
  });

  it("leaves plain sentences alone", () => {
    expect(speakableText("Shall I place this order?")).toBe("Shall I place this order?");
  });
});
