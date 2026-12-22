// A price limit the customer gave ("under 300") lives in the conversation, not
// in the profile, so the MCP server cannot know it. The model passes it to
// preview_order as max_total, and the server refuses a summary above it.
//
// The eval runs showed two ways the model gets that wrong, so two rules are
// enforced here in code:
//
//   1. A limit counts only if the customer typed that number in the chat.
//      (The model once sent the profile budget as a limit and cut "biryani for
//      two" down to one.)
//   2. Once a limit has been used in a turn, it stays for the rest of that turn.
//      (The model once was refused, then called preview_order again without the
//      limit and got its summary.)
//
// In a later turn the model decides again: the customer has spoken since, and
// may have agreed to pay more. They still see the total and must say yes.

import { toolNameOf, type ChatMessage } from "./history";

/** The max_total the model sent with a preview_order call, if it sent a usable one. */
export function maxTotalOf(input: unknown): number | undefined {
  const value = typeof input === "object" && input !== null ? (input as Record<string, unknown>).max_total : undefined;
  return typeof value === "number" && value > 0 ? value : undefined;
}

/** Every number the customer has typed in the chat. "under 300" gives 300; "1,500" gives 1500. */
export function amountsTyped(messages: ChatMessage[]): Set<number> {
  const amounts = new Set<number>();
  for (const message of messages) {
    if (message.role !== "user") continue;
    for (const part of message.parts ?? []) {
      for (const match of (part.text ?? "").matchAll(/\d[\d,]*(?:\.\d+)?/g)) amounts.add(Number(match[0].replace(/,/g, "")));
    }
  }
  return amounts;
}

/**
 * The limit a preview_order call must use.
 * `inForce` is the limit already used in this turn, `asked` is what the model sent now.
 */
export function limitToApply(inForce: number | undefined, asked: number | undefined, typed: Set<number>): number | undefined {
  const stated = asked !== undefined && typed.has(asked) ? asked : undefined; // rule 1
  if (inForce === undefined) return stated;
  return stated === undefined ? inForce : Math.min(stated, inForce); // rule 2: it cannot be dropped or raised
}

/**
 * The limit already in force in the turn being answered. Usually none: it is
 * only set when a turn failed half way and is being continued.
 */
export function limitInForce(messages: ChatMessage[]): number | undefined {
  const typed = amountsTyped(messages);
  const lastUserAt = messages.findLastIndex((message) => message.role === "user");
  let inForce: number | undefined;
  for (const message of messages.slice(lastUserAt + 1)) {
    for (const part of message.parts ?? []) {
      if (toolNameOf(part) === "preview_order") inForce = limitToApply(inForce, maxTotalOf(part.input), typed);
    }
  }
  return inForce;
}
