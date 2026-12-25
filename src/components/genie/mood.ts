// Which face the Genie character shows. Plain functions, so the choice can be
// unit-tested without a browser.

export type Mood = "idle" | "listening" | "thinking" | "speaking" | "happy" | "sorry" | "shy";

/** What the chat page knows at any moment. */
export type ChatMoment = {
  /** The microphone is open. */
  listening: boolean;
  /** A reply is being read aloud. */
  speaking: boolean;
  /** A message was sent and nothing has come back yet. */
  waiting: boolean;
  /** A reply is arriving. */
  replying: boolean;
  /** The reply that is arriving already has words in it (before that, Genie is still using its tools). */
  hasWords: boolean;
  /** The last turn failed: the model could not answer. */
  failed: boolean;
  /** How the last finished reply ended. */
  lastTurn: TurnOutcome;
};

export type TurnOutcome = "placed" | "refused" | null;

/**
 * One mood at a time, in this order of importance: what the customer is doing
 * (talking), what Genie is doing (working, answering), then how the last turn ended.
 */
export function genieMood(moment: ChatMoment): Mood {
  if (moment.listening) return "listening";
  if (moment.waiting || (moment.replying && !moment.hasWords)) return "thinking";
  if (moment.replying || moment.speaking) return "speaking";
  if (moment.failed) return "sorry";
  if (moment.lastTurn === "placed") return "happy";
  if (moment.lastTurn === "refused") return "sorry";
  return "idle";
}

// Refusals that mean "you cannot have this". A refusal that only asks for a
// yes (or a second yes) is part of a normal order and is not one of them.
const HARD_REFUSALS = new Set(["ALLERGEN_CONFLICT", "DIET_CONFLICT", "RESTAURANT_CLOSED"]);

/** How a finished reply ended, from its tool calls: an order placed, a dish or restaurant refused, or neither. */
export function turnOutcome(calls: { toolName: string; succeeded: boolean; refusedCode: string | null }[]): TurnOutcome {
  if (calls.some((call) => call.toolName === "place_order" && call.succeeded)) return "placed";
  if (calls.some((call) => call.refusedCode !== null && HARD_REFUSALS.has(call.refusedCode))) return "refused";
  return null;
}

/** The short line under Genie's name in the chat. */
export function moodLine(mood: Mood): string {
  if (mood === "listening") return "Listening…";
  if (mood === "thinking") return "Working on it…";
  if (mood === "speaking") return "Answering…";
  return "Nothing is placed without your yes";
}
