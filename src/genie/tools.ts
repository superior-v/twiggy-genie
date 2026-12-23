// Genie's tools are the Twiggy MCP tools.
//
// Genie connects to the same MCP server that outside assistants use at /mcp,
// as an MCP client. The only difference is the wire: an in-memory connection
// inside this process, so there is no extra network hop per tool call.
//
// Two tools get a wrapper here, because Genie can see the conversation and
// the MCP server cannot:
//   preview_order  remembers that a summary was made in this turn, and holds the
//                  customer's price limit steady (price-limit.ts)
//   place_order    asks decidePlaceOrder (confirmation.ts) before calling the server

import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { dynamicTool, jsonSchema, type JSONSchema7, type ToolSet } from "ai";

import type { User } from "../lib/auth";
import { buildTwiggyServer } from "../mcp/server";
import { decidePlaceOrder, type ConversationFacts } from "./confirmation";
import { limitToApply, maxTotalOf } from "./price-limit";

type ToolOutput = Record<string, unknown>;

const ALREADY_IN_INSTRUCTIONS = new Set(["get_profile", "get_preferences", "get_suggestions"]);

export type PriceLimitFacts = { inForce: number | undefined; typed: Set<number> };

export async function connectGenieTools(user: User, facts: ConversationFacts, limit: PriceLimitFacts) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await buildTwiggyServer(user).connect(serverSide);
  const mcp = new Client({ name: "genie", version: "1.0.0" });
  await mcp.connect(clientSide);

  /** Call an MCP tool. A refusal comes back as { error: { code, message } } for the model to read. */
  async function call(name: string, input: unknown): Promise<ToolOutput> {
    const result = await mcp.callTool({ name, arguments: (input ?? {}) as Record<string, unknown> });
    if (!result.isError) return (result.structuredContent ?? {}) as ToolOutput;
    const text = result.content.find((part) => part.type === "text")?.text ?? "The tool failed.";
    try {
      return JSON.parse(text) as ToolOutput;
    } catch {
      return { error: { code: "TOOL_ERROR", message: text } };
    }
  }

  // Every MCP tool becomes a tool the model can call, with the MCP description and input schema.
  // Except the three that only read the profile, the memory and the suggestions: Genie already has those in its
  // instructions, rebuilt on every request, so calling them would cost a model step for nothing.
  const { tools: definitions } = await mcp.listTools();
  const tools: ToolSet = {};
  for (const definition of definitions) {
    if (ALREADY_IN_INSTRUCTIONS.has(definition.name)) continue;
    tools[definition.name] = dynamicTool({
      description: definition.description,
      inputSchema: jsonSchema(definition.inputSchema as JSONSchema7), // MCP input schemas are JSON Schema
      execute: (input) => call(definition.name, input),
    });
  }

  let previewedThisTurn = facts.previewedThisTurn;
  let limitInForce = limit.inForce;

  tools.preview_order = dynamicTool({
    description: tools.preview_order.description,
    inputSchema: tools.preview_order.inputSchema, // the MCP tool's own: an optional max_total
    execute: async (input) => {
      // Code decides which limit applies, not only what the model sent this time.
      limitInForce = limitToApply(limitInForce, maxTotalOf(input), limit.typed);
      const output = await call("preview_order", limitInForce === undefined ? {} : { max_total: limitInForce });
      if (!output.error) previewedThisTurn = true;
      return output;
    },
  });

  tools.place_order = dynamicTool({
    description:
      "Place the order that preview_order summarised. Call it only when the customer's latest message clearly says yes to the summary you showed them in an earlier turn. If it answers RECONFIRMATION_REQUIRED or CONFIRMATION_NOT_GIVEN, do what the message says and wait for the customer.",
    // Only the id. The second-confirmation amount is added by code below, never by the model.
    inputSchema: jsonSchema({
      type: "object",
      properties: {
        confirmation_id: { type: "string", description: "The confirmation_id returned by preview_order." },
      },
      required: ["confirmation_id"],
    }),
    execute: async (input) => {
      const confirmationId = String((input as { confirmation_id?: unknown })?.confirmation_id ?? "");
      const decision = decidePlaceOrder({ ...facts, confirmationId, previewedThisTurn });
      if (!decision.allow) return { error: { code: decision.code, message: decision.message } };
      return call("place_order", {
        confirmation_id: confirmationId,
        ...(decision.confirmedTotal === undefined ? {} : { confirmed_total: decision.confirmedTotal }),
      });
    },
  });

  return { tools, close: () => mcp.close() };
}
