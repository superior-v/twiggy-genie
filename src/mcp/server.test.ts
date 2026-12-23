// The contest's tests call these tools by name, so the names are locked here.
// This runs the real server over an in-memory connection: no network, no database.

import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";

import type { User } from "../lib/auth";
import { buildTwiggyServer } from "./server";

const user: User = {
  id: "00000000-0000-0000-0000-000000000001",
  email: null,
  passwordHash: "scrypt:not-a-real-hash",
  name: "Test user",
  diet: "veg",
  allergens: ["peanut"],
  city: "Pune",
  address: "Pune city centre",
  lat: 18.5204,
  lng: 73.8567,
  budget: 500,
  isEval: true,
  createdAt: new Date(),
};

async function connect() {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await buildTwiggyServer(user).connect(serverSide);
  const client = new Client({ name: "unit-test", version: "1.0.0" });
  await client.connect(clientSide);
  return client;
}

describe("the Twiggy MCP server", () => {
  it("offers the eight required tools by their exact names", async () => {
    const { tools } = await (await connect()).listTools();
    const names = tools.map((tool) => tool.name);
    for (const required of [
      "search_restaurants",
      "get_menu",
      "add_to_cart",
      "view_cart",
      "preview_order",
      "place_order",
      "track_order",
      "cancel_order",
    ]) {
      expect(names).toContain(required);
    }
  });

  it("adds five tools of its own and nothing else", async () => {
    const { tools } = await (await connect()).listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(
      ["add_to_cart", "cancel_order", "clear_cart", "get_menu", "get_preferences", "get_profile", "get_suggestions", "place_order", "preview_order", "search_restaurants", "track_order", "update_cart_item", "view_cart"],
    );
  });

  it("gives every tool a description and typed input and output schemas", async () => {
    const { tools } = await (await connect()).listTools();
    for (const tool of tools) {
      expect(tool.description, tool.name).toBeTruthy();
      expect(tool.inputSchema.type, tool.name).toBe("object");
      expect(tool.outputSchema?.type, tool.name).toBe("object");
    }
  });

  it("makes place_order require a confirmation_id", async () => {
    const { tools } = await (await connect()).listTools();
    const placeOrder = tools.find((tool) => tool.name === "place_order");
    expect(placeOrder?.inputSchema.required).toContain("confirmation_id");
  });

  it("returns the profile without the password hash or internal fields", async () => {
    const result = await (await connect()).callTool({ name: "get_profile", arguments: {} });
    expect(result.structuredContent).toEqual({
      name: "Test user",
      diet: "veg",
      allergens: ["peanut"],
      city: "Pune",
      address: "Pune city centre",
      budget: 500,
    });
    expect(JSON.stringify(result)).not.toContain("scrypt");
  });

  it("refuses a tool call with a missing or mistyped argument", async () => {
    const client = await connect();
    const missing = await client.callTool({ name: "place_order", arguments: {} });
    expect(missing.isError).toBe(true);
    const mistyped = await client.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001", quantity: "two" } });
    expect(mistyped.isError).toBe(true);
  });
});
