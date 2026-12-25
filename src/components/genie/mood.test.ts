import { describe, expect, it } from "vitest";

import { genieMood, moodLine, turnOutcome, type ChatMoment } from "./mood";

const quiet: ChatMoment = { listening: false, speaking: false, waiting: false, replying: false, hasWords: false, failed: false, lastTurn: null };

describe("genieMood", () => {
  it("is idle when nothing is happening", () => {
    expect(genieMood(quiet)).toBe("idle");
  });

  it("listens while the microphone is open, whatever else is true", () => {
    expect(genieMood({ ...quiet, listening: true, lastTurn: "placed", failed: true })).toBe("listening");
  });

  it("thinks until the reply has words, then speaks", () => {
    expect(genieMood({ ...quiet, waiting: true })).toBe("thinking");
    expect(genieMood({ ...quiet, replying: true, hasWords: false })).toBe("thinking");
    expect(genieMood({ ...quiet, replying: true, hasWords: true })).toBe("speaking");
  });

  it("speaks while a reply is read aloud", () => {
    expect(genieMood({ ...quiet, speaking: true })).toBe("speaking");
  });

  it("shows how the last turn ended once it is over", () => {
    expect(genieMood({ ...quiet, lastTurn: "placed" })).toBe("happy");
    expect(genieMood({ ...quiet, lastTurn: "refused" })).toBe("sorry");
    expect(genieMood({ ...quiet, failed: true, lastTurn: "placed" })).toBe("sorry");
  });
});

describe("turnOutcome", () => {
  const call = (toolName: string, succeeded: boolean, refusedCode: string | null = null) => ({ toolName, succeeded, refusedCode });

  it("is placed when place_order went through", () => {
    expect(turnOutcome([call("place_order", true)])).toBe("placed");
  });

  it("is refused when a dish or restaurant was refused", () => {
    expect(turnOutcome([call("search_restaurants", true), call("add_to_cart", false, "ALLERGEN_CONFLICT")])).toBe("refused");
    expect(turnOutcome([call("add_to_cart", false, "RESTAURANT_CLOSED")])).toBe("refused");
  });

  it("does not count being asked for a yes as a refusal", () => {
    expect(turnOutcome([call("place_order", false, "RECONFIRMATION_REQUIRED")])).toBeNull();
    expect(turnOutcome([call("place_order", false, "CONFIRMATION_NOT_GIVEN")])).toBeNull();
  });

  it("is nothing for an ordinary turn", () => {
    expect(turnOutcome([call("search_restaurants", true), call("add_to_cart", true), call("preview_order", true)])).toBeNull();
    expect(turnOutcome([])).toBeNull();
  });
});

describe("moodLine", () => {
  it("says what Genie is doing, and otherwise states the promise", () => {
    expect(moodLine("listening")).toBe("Listening…");
    expect(moodLine("thinking")).toBe("Working on it…");
    expect(moodLine("happy")).toBe("Nothing is placed without your yes");
  });
});
