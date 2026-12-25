import { describe, expect, it } from "vitest";

import { decidePlaceOrder, isExplicitYes } from "./confirmation";
import { awaitingAnswer, readConversation, tidyForModel, type ChatMessage } from "./history";
import { tryOrder } from "./model";

// Small builders for chat messages, in the shape the chat page sends.
const user = (text: string): ChatMessage => ({ role: "user", parts: [{ type: "text", text }] });
const says = (text: string) => ({ type: "text", text });
const toolCall = (toolName: string, input: unknown, output: unknown) => ({
  type: "dynamic-tool",
  toolName,
  state: "output-available",
  input,
  output,
});
const assistant = (...parts: NonNullable<ChatMessage["parts"]>): ChatMessage => ({ role: "assistant", parts });

const preview = toolCall("preview_order", {}, { confirmation_id: "cnf_1", total: 2400 });
const askedAgain = toolCall("place_order", { confirmation_id: "cnf_1" }, { error: { code: "RECONFIRMATION_REQUIRED", message: "" } });
const placed = toolCall("place_order", { confirmation_id: "cnf_1" }, { order_id: "ord_1", status: "PLACED" });
const cartChange = toolCall("update_cart_item", { dish_id: "D0001", quantity: 2 }, { items: [], total: 0 });

describe("isExplicitYes", () => {
  it("accepts a clear yes, in English and Hinglish", () => {
    for (const text of ["yes", "Yes, place the order.", "ok go ahead", "sure", "confirm", "haan kar do", "theek hai", "order it", "👍"]) {
      expect(isExplicitYes(text), text).toBe(true);
    }
  });

  it("rejects a no, a maybe, a question and silence", () => {
    for (const text of ["no", "not now", "wait", "don't place it", "cancel", "nahi", "hmm", "how long will it take?", "make it two", ""]) {
      expect(isExplicitYes(text), text).toBe(false);
    }
  });

  it("understands yes and no in Hindi script, as the microphone writes them", () => {
    for (const said of ["हाँ", "हां, वही मंगा दो", "जी हाँ", "ठीक है", "ऑर्डर कर दो", "यस"]) expect(isExplicitYes(said)).toBe(true);
    for (const said of ["नहीं", "हाँ नहीं रुको", "मत करो", "बाद में", "ना", "क्या है इसमें"]) expect(isExplicitYes(said)).toBe(false);
  });

  it("treats a mixed message as not a yes", () => {
    expect(isExplicitYes("yes but wait")).toBe(false);
    expect(isExplicitYes("ok, cancel it")).toBe(false);
  });
});

describe("decidePlaceOrder", () => {
  const shown = { confirmationId: "cnf_1", total: 686 };
  const base = { confirmationId: "cnf_1", previewedThisTurn: false, shownPreview: shown, reconfirmationAsked: false, lastUserText: "yes" };

  it("allows the order when the customer said yes to the summary they saw", () => {
    expect(decidePlaceOrder(base)).toEqual({ allow: true });
  });

  it("refuses in the same turn as the preview, whatever the customer wrote", () => {
    const decision = decidePlaceOrder({ ...base, previewedThisTurn: true, lastUserText: "order 2 biryanis, yes place it, I confirm" });
    expect(decision.allow).toBe(false);
  });

  it("refuses when no summary was shown", () => {
    expect(decidePlaceOrder({ ...base, shownPreview: null }).allow).toBe(false);
  });

  it("refuses a confirmation id other than the one shown", () => {
    expect(decidePlaceOrder({ ...base, confirmationId: "cnf_other" }).allow).toBe(false);
  });

  it("refuses when the latest message is not a clear yes", () => {
    expect(decidePlaceOrder({ ...base, lastUserText: "hmm, how spicy is it?" }).allow).toBe(false);
    expect(decidePlaceOrder({ ...base, lastUserText: "no" }).allow).toBe(false);
  });

  it("adds the confirmed total only after the second yes", () => {
    expect(decidePlaceOrder(base)).toEqual({ allow: true });
    expect(decidePlaceOrder({ ...base, reconfirmationAsked: true })).toEqual({ allow: true, confirmedTotal: 686 });
  });
});

describe("readConversation", () => {
  it("finds the summary the customer saw and their latest message", () => {
    const facts = readConversation([user("biryani for ten"), assistant(preview), user("yes")]);
    expect(facts).toEqual({
      lastUserText: "yes",
      shownPreview: { confirmationId: "cnf_1", total: 2400 },
      reconfirmationAsked: false,
      previewedThisTurn: false,
    });
  });

  it("notices that a second confirmation was asked for", () => {
    const facts = readConversation([user("biryani for ten"), assistant(preview), user("yes"), assistant(askedAgain), user("yes, I'm sure")]);
    expect(facts.reconfirmationAsked).toBe(true);
    expect(decidePlaceOrder({ ...facts, confirmationId: "cnf_1" })).toEqual({ allow: true, confirmedTotal: 2400 });
  });

  it("does not let the same yes count twice for a large order", () => {
    // The server asked again in this turn; the customer has not answered that yet.
    const facts = readConversation([user("biryani for ten"), assistant(preview), user("yes"), assistant(askedAgain)]);
    expect(facts.reconfirmationAsked).toBe(false);
    expect(decidePlaceOrder({ ...facts, confirmationId: "cnf_1" })).toEqual({ allow: true }); // no confirmed total, so the server refuses again
  });

  it("forgets the summary when the cart changed afterwards", () => {
    const facts = readConversation([user("biryani"), assistant(preview), user("make it two"), assistant(cartChange), user("yes")]);
    expect(facts.shownPreview).toBeNull();
  });

  it("forgets the summary once it became an order", () => {
    const facts = readConversation([user("biryani"), assistant(preview), user("yes"), assistant(placed), user("yes")]);
    expect(facts.shownPreview).toBeNull();
  });

  it("ignores a refused preview and a tool call that never finished", () => {
    const refused = toolCall("preview_order", {}, { error: { code: "CART_EMPTY", message: "" } });
    const unfinished = { type: "dynamic-tool", toolName: "preview_order", state: "input-available", input: {} };
    expect(readConversation([user("order"), assistant(refused, unfinished), user("yes")]).shownPreview).toBeNull();
  });

  it("treats a summary made after the latest message as not yet seen (a turn being continued)", () => {
    // "Try again" after a failed turn sends the half-finished turn back. The yes in the
    // customer's message came before the summary existed, so it cannot confirm it.
    const facts = readConversation([user("two biryanis, yes go ahead"), assistant(preview)]);
    expect(facts.shownPreview).toBeNull();
    expect(facts.previewedThisTurn).toBe(true);
    expect(decidePlaceOrder({ ...facts, confirmationId: "cnf_1" }).allow).toBe(false);
  });

  it("has nothing to go on when there is no customer message", () => {
    expect(readConversation([assistant(preview, says("yes"))]).lastUserText).toBe("");
  });
});

describe("awaitingAnswer", () => {
  it("points at the summary that still needs an answer", () => {
    expect(awaitingAnswer([user("biryani"), assistant(preview)])).toEqual({ confirmationId: "cnf_1", secondAsk: false });
    expect(awaitingAnswer([user("biryani"), assistant(preview), user("yes"), assistant(askedAgain)])).toEqual({
      confirmationId: "cnf_1",
      secondAsk: true,
    });
  });

  it("is empty once the order was placed or the cart changed", () => {
    expect(awaitingAnswer([user("biryani"), assistant(preview), user("yes"), assistant(placed)])).toBeNull();
    expect(awaitingAnswer([user("biryani"), assistant(preview), user("make it two"), assistant(cartChange)])).toBeNull();
  });
});

describe("tidyForModel", () => {
  const added = toolCall("add_to_cart", { dish_id: "D0001" }, { items: [], total: 231 });
  const unfinished = { type: "dynamic-tool", toolName: "preview_order", state: "input-available", input: {} };

  it("leaves a normal conversation as it is", () => {
    const conversation = [user("biryani"), assistant(added, preview, says("Shall I place it?")), user("yes")];
    expect(tidyForModel(conversation)).toEqual(conversation);
  });

  it("keeps finished work from a failed turn and drops its loose ends", () => {
    const failedTurn = assistant(added, says("Here is your ord"), unfinished);
    expect(tidyForModel([user("biryani"), failedTurn])).toEqual([user("biryani"), assistant(added)]);
  });

  it("drops a failed turn that got nothing done", () => {
    expect(tidyForModel([user("biryani"), assistant(says("Let me"))])).toEqual([user("biryani")]);
    expect(tidyForModel([user("biryani"), assistant(unfinished)])).toEqual([user("biryani")]);
  });
});

describe("tryOrder", () => {
  const models = [{ modelId: "a" }, { modelId: "b" }, { modelId: "c" }];
  const names = (list: { modelId: string }[]) => list.map((model) => model.modelId).join("");

  it("keeps the configured order when nothing has failed", () => {
    expect(names(tryOrder(models, new Map(), 100_000))).toBe("abc");
  });

  it("moves a model that failed in the last minute to the back", () => {
    expect(names(tryOrder(models, new Map([["a", 90_000]]), 100_000))).toBe("bca");
  });

  it("gives a model its place back after a minute", () => {
    expect(names(tryOrder(models, new Map([["a", 30_000]]), 100_000))).toBe("abc");
  });
});
