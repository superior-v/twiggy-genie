// Reads the chat so far and works out what the confirmation rule needs to know.
//
// The browser sends the whole conversation with every message. Tool calls
// from earlier turns are in there with their results, so the facts come from
// what the tools actually returned, not from what the model said.

import type { ConversationFacts } from "./confirmation";

// The parts of a chat message this file looks at. Chat messages from the
// AI SDK have this shape; keeping it small makes the functions easy to test.
type Part = {
  type: string;
  text?: string;
  toolName?: string;
  state?: string;
  input?: unknown;
  output?: unknown;
};
export type ChatMessage = { role: string; parts?: Part[] };

type ShownPreview = { confirmationId: string; total: number };
type OrderState = { preview: ShownPreview | null; reconfirmationAsked: boolean };

const CART_CHANGING_TOOLS = ["add_to_cart", "update_cart_item", "clear_cart"];
const FINISHED_TOOL_STATES = ["output-available", "output-error"];

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}

/** The name of the tool a message part belongs to, or null if it is not a tool call. */
export function toolNameOf(part: Part): string | null {
  if (part.type === "dynamic-tool") return part.toolName ?? null;
  if (part.type.startsWith("tool-")) return part.type.slice("tool-".length);
  return null;
}

/** True when this part is a preview_order call that produced a summary. */
function isNewSummary(part: Part): boolean {
  return (
    toolNameOf(part) === "preview_order" &&
    part.state === "output-available" &&
    field(part.output, "error") === undefined
  );
}

/** Replay the tool calls in these messages: which order summary is current at the end, if any? */
function orderStateAfter(messages: ChatMessage[]): OrderState {
  const state: OrderState = { preview: null, reconfirmationAsked: false };

  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const part of message.parts ?? []) {
      const tool = toolNameOf(part);
      if (!tool || part.state !== "output-available") continue;
      const refused = field(part.output, "error") !== undefined;

      if (tool === "preview_order" && !refused) {
        const confirmationId = field(part.output, "confirmation_id");
        const total = field(part.output, "total");
        if (typeof confirmationId === "string" && typeof total === "number") {
          state.preview = { confirmationId, total };
          state.reconfirmationAsked = false;
        }
      } else if (tool === "place_order") {
        const sameSummary = field(part.input, "confirmation_id") === state.preview?.confirmationId;
        if (!refused) {
          state.preview = null; // that summary became an order
          state.reconfirmationAsked = false;
        } else if (sameSummary && field(field(part.output, "error"), "code") === "RECONFIRMATION_REQUIRED") {
          state.reconfirmationAsked = true;
        }
      } else if (CART_CHANGING_TOOLS.includes(tool) && !refused) {
        state.preview = null; // the cart changed, so the old summary no longer describes it
        state.reconfirmationAsked = false;
      }
    }
  }
  return state;
}

/**
 * For the server's confirmation rule: what had the customer seen when they
 * wrote their latest message?
 *
 * Only tool calls before that message count as "seen". Anything after it
 * belongs to the turn still being answered (this happens when a turn failed
 * half way and the page asks to continue it).
 */
export function readConversation(messages: ChatMessage[]): ConversationFacts {
  const lastUserAt = messages.findLastIndex((message) => message.role === "user");
  if (lastUserAt === -1) {
    return { lastUserText: "", shownPreview: null, reconfirmationAsked: false, previewedThisTurn: false };
  }

  const seen = orderStateAfter(messages.slice(0, lastUserAt));
  const thisTurn = messages.slice(lastUserAt + 1);
  return {
    lastUserText: (messages[lastUserAt].parts ?? [])
      .filter((part) => part.type === "text")
      .map((part) => part.text ?? "")
      .join(" ")
      .trim(),
    shownPreview: seen.preview,
    reconfirmationAsked: seen.reconfirmationAsked,
    previewedThisTurn: thisTurn.some((message) => message.role === "assistant" && (message.parts ?? []).some(isNewSummary)),
  };
}

/** For the chat page: which order summary is still waiting for the customer's answer? */
export function awaitingAnswer(messages: ChatMessage[]): { confirmationId: string; secondAsk: boolean } | null {
  const state = orderStateAfter(messages);
  return state.preview ? { confirmationId: state.preview.confirmationId, secondAsk: state.reconfirmationAsked } : null;
}

/**
 * Tidy a conversation before it goes to the model.
 *
 * When a turn fails half way, the page still holds what Genie had done and
 * sends it back on "Try again". Finished tool calls are kept, so Genie carries
 * on from there instead of repeating them (adding the same dish twice).
 * Unfinished tool calls are dropped everywhere, and in a trailing assistant
 * message so is any half-written text after its last finished tool call.
 */
export function tidyForModel<Message extends ChatMessage>(messages: Message[]): Message[] {
  const tidy: Message[] = [];

  messages.forEach((message, index) => {
    if (message.role !== "assistant") {
      tidy.push(message);
      return;
    }
    let parts = (message.parts ?? []).filter((part) => !toolNameOf(part) || FINISHED_TOOL_STATES.includes(part.state ?? ""));
    if (index === messages.length - 1) {
      const lastToolAt = parts.findLastIndex((part) => toolNameOf(part) !== null);
      parts = parts.slice(0, lastToolAt + 1);
    }
    const hasContent = parts.some((part) => toolNameOf(part) !== null || (part.type === "text" && part.text?.trim()));
    if (hasContent) tidy.push({ ...message, parts });
  });
  return tidy;
}
