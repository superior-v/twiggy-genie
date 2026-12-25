// The short suggestions above the message box during a conversation.
// Each one only sends a chat message, exactly as if it had been typed.

import type { TurnOutcome } from "./mood";

export type ChatSituation = {
  /** An order summary is on screen, waiting for yes or no. */
  waitingForYes: boolean;
  /** How many dishes are in the real cart. */
  cartCount: number;
  /** How the last finished reply ended. */
  lastTurn: TurnOutcome;
  /** The customer has a usual order that can be ordered now. */
  hasUsual: boolean;
};

/** At most three, and none while an order summary is waiting: its own Yes and Not now buttons are the answer. */
export function quickReplies(now: ChatSituation): string[] {
  if (now.waitingForYes) return [];
  if (now.lastTurn === "placed") return ["Where is my order?"];
  if (now.cartCount > 0) return ["Show me the order summary", "What's in my cart?", "Empty my cart"];
  return now.hasUsual ? ["My usual, please", "What do you recommend?"] : ["What do you recommend?"];
}
