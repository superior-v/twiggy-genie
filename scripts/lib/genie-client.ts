// Talks to Genie over HTTP the same way the chat page does, for scripts.

import { DefaultChatTransport, readUIMessageStream, type UIMessage } from "ai";

export type ToolStep = { tool: string; input: unknown; output: unknown };
export type Turn = { text: string; tools: ToolStep[]; ms: number; messages: UIMessage[] };

/** A fresh test user with the given profile, from the contest's token endpoint. */
export async function evalToken(base: string, profile: Record<string, unknown>): Promise<string> {
  const response = await fetch(`${base}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(profile),
  });
  const body = (await response.json()) as { token?: string };
  if (response.status !== 201 || !body.token) throw new Error(`/api/eval/token failed: ${response.status} ${JSON.stringify(body)}`);
  return body.token;
}

/** Send one customer message and wait for Genie's whole reply. `history` is the conversation so far. */
export async function genieTurn(base: string, token: string, history: UIMessage[], text: string): Promise<Turn> {
  const started = Date.now();
  const customer: UIMessage = { id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] };
  const messages = [...history, customer];

  const transport = new DefaultChatTransport<UIMessage>({
    api: `${base}/api/genie`,
    headers: { authorization: `Bearer ${token}` },
  });
  const stream = await transport.sendMessages({
    trigger: "submit-message",
    chatId: "script",
    messageId: undefined,
    messages,
    abortSignal: undefined,
  });

  let reply: UIMessage | undefined;
  for await (const snapshot of readUIMessageStream({ stream })) reply = snapshot;
  if (!reply) throw new Error("Genie sent no reply.");

  const tools: ToolStep[] = [];
  let replyText = "";
  for (const part of reply.parts) {
    if (part.type === "text") replyText += part.text;
    if (part.type === "dynamic-tool") tools.push({ tool: part.toolName, input: part.input, output: "output" in part ? part.output : undefined });
  }
  return { text: replyText.trim(), tools, ms: Date.now() - started, messages: [...messages, reply] };
}
