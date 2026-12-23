// Genie: the model, its instructions and its tools, put together for one request.

import { isStepCount, ToolLoopAgent } from "ai";

import type { User } from "../lib/auth";
import { cuisinesInCity } from "../lib/catalogue";
import { getHabits } from "../lib/habits";
import { getSuggestions } from "../lib/suggestions";
import { readConversation, type ChatMessage } from "./history";
import { genieModel } from "./model";
import { amountsTyped, limitInForce } from "./price-limit";
import { genieInstructions } from "./prompt";
import { connectGenieTools } from "./tools";

// One turn is a loop: the model calls a tool, reads the result, and repeats
// until it answers in words. This caps the loop so a confused model cannot run forever.
const MAX_STEPS = 12;

export async function createGenie(user: User, messages: ChatMessage[]) {
  const facts = readConversation(messages);
  const [{ tools, close }, cuisines, habits, ideas] = await Promise.all([
    connectGenieTools(user, facts, { inForce: limitInForce(messages), typed: amountsTyped(messages) }),
    cuisinesInCity(user.city),
    getHabits(user), // preference memory, from past orders
    getSuggestions(user), // dishes that suit the time of day
  ]);

  const agent = new ToolLoopAgent({
    model: genieModel(),
    instructions: genieInstructions(user, cuisines, habits, ideas),
    tools,
    stopWhen: isStepCount(MAX_STEPS),
    temperature: 0.2,
    maxRetries: 1,
    providerOptions: { google: { thinkingConfig: { thinkingLevel: "low" } } },
  });

  return { agent, close };
}
