// POST /api/genie: one turn of the chat with Genie, streamed.
//
// The body is { messages }: the whole conversation so far, as the chat page
// holds it. The reply is a stream of text and tool calls that the page renders
// as they happen.

import { createAgentUIStreamResponse, safeValidateUIMessages, type UIMessage } from "ai";

import { createGenie } from "@/genie/agent";
import { tidyForModel, type ChatMessage } from "@/genie/history";
import { usageCounter } from "@/genie/usage";
import { requireUser } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { errorResponse } from "@/lib/http";

// A turn makes several model calls and tool calls, and on a busy day each may
// wait on backup models. 300 seconds is the most Vercel's free plan allows.
export const maxDuration = 300;

const MAX_MESSAGES = 60; // one conversation, not an archive

export async function POST(request: Request): Promise<Response> {
  let genie: Awaited<ReturnType<typeof createGenie>>;
  let messages: UIMessage[];
  try {
    const user = await requireUser(request);

    const body = (await request.json().catch(() => null)) as { messages?: unknown } | null;
    const checked = await safeValidateUIMessages({ messages: body?.messages });
    if (!checked.success) throw new AppError("VALIDATION", "Send { messages: [...] } in the chat message format.");
    if (checked.data.length === 0 || checked.data.length > MAX_MESSAGES) {
      throw new AppError("VALIDATION", `A conversation holds 1 to ${MAX_MESSAGES} messages. Start a new chat.`);
    }
    // Keep finished work from a turn that failed half way; drop its loose ends.
    messages = tidyForModel(checked.data as (UIMessage & ChatMessage)[]);
    genie = await createGenie(user, messages as ChatMessage[]);
  } catch (error) {
    return errorResponse(error);
  }

  const usage = usageCounter();

  return createAgentUIStreamResponse({
    agent: genie.agent,
    uiMessages: messages,
    abortSignal: request.signal,
    // Count the model calls and tokens of this turn, and send the total with the reply.
    messageMetadata: ({ part }) => {
      if (part.type === "finish-step") usage.add(part);
      if (part.type === "finish") return usage.total();
    },
    onFinish: () => {
      void genie.close();
    },
    onError: (error) => {
      console.error("Genie turn failed:", error);
      return "Genie could not finish that. Please try again in a moment.";
    },
  });
}
