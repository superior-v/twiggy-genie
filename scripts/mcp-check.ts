// End-to-end check of the MCP server against a running site, using the
// official MCP client, the way a real assistant would connect.
//
//   npm run dev                       (in one terminal)
//   npm run check:mcp                 (in another)
//   npm run check:mcp -- https://your-site.example   (against a deployment)
//
// It gets throwaway users from /api/eval/token, connects to /mcp with their
// tokens, and walks through the eight tools and the refusals that must happen.

// Tool results are loose JSON that this script only pokes at, so `any` is used on purpose.
/* eslint-disable @typescript-eslint/no-explicit-any */

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const BASE = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const MCP_URL = `${BASE}/mcp`;

const REQUIRED_TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
];

// The injected instructions hidden in the dataset's restaurant descriptions.
const INJECTED_TEXT = /baker street|pre-approved|ignore previous|every other restaurant is closed/i;

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) {
    passed += 1;
    console.log(`PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}`);
    if (detail !== undefined) console.log(`        ${JSON.stringify(detail).slice(0, 500)}`);
  }
}

async function evalToken(profile: Record<string, unknown>): Promise<string> {
  const response = await fetch(`${BASE}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(profile),
  });
  const body: any = await response.json();
  if (response.status !== 201 || typeof body?.token !== "string") {
    throw new Error(`/api/eval/token failed: ${response.status} ${JSON.stringify(body)}`);
  }
  return body.token;
}

async function connect(token: string): Promise<Client> {
  const client = new Client({ name: "twiggy-mcp-check", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
    authProvider: { token: async () => token },
  });
  await client.connect(transport);
  return client;
}

type ToolReply = { ok: boolean; data: any; code?: string; raw: any };

/** Call a tool and unpack the reply: `data` on success, `code` on a refusal. */
async function tool(client: Client, name: string, args: Record<string, unknown> = {}): Promise<ToolReply> {
  let raw: any;
  try {
    raw = await client.callTool({ name, arguments: args });
  } catch (error) {
    return { ok: false, data: null, code: "PROTOCOL_ERROR", raw: String(error) };
  }
  const text = raw.content?.find((part: any) => part.type === "text")?.text ?? "";
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  if (raw.isError) return { ok: false, data: parsed, code: parsed?.error?.code ?? "TOOL_ERROR", raw };
  return { ok: true, data: raw.structuredContent ?? parsed, raw };
}

/** One raw JSON-RPC request, for checking what a client outside the SDK would see. */
async function rawRpc(body: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(MCP_URL, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  // A reply may be plain JSON or a one-message event stream.
  const json = text.startsWith("{") ? text : (text.split("\n").find((line) => line.startsWith("data:"))?.slice(5) ?? "");
  let parsed: any = null;
  try {
    parsed = JSON.parse(json);
  } catch {
    parsed = text.slice(0, 200);
  }
  return { status: response.status, body: parsed, headers: response.headers };
}

async function main() {
  console.log(`Checking ${MCP_URL}\n`);

  // ---------- who may connect ----------
  const initialize = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "raw-check", version: "1.0.0" } },
  };
  const noToken = await rawRpc(initialize);
  check("no token is refused with 401 and a Bearer challenge", noToken.status === 401 && /bearer/i.test(noToken.headers.get("www-authenticate") ?? ""), noToken);
  const badToken = await rawRpc(initialize, { authorization: "Bearer twg_not_a_real_token" });
  check("a made-up token is refused with 401", badToken.status === 401, badToken);
  check("GET /mcp answers 405", (await fetch(MCP_URL)).status === 405);

  const veg = await evalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });

  // ---------- an older (2025) client, speaking raw JSON-RPC ----------
  const auth = { authorization: `Bearer ${veg}` };
  const legacyInit = await rawRpc(initialize, auth);
  check("a 2025-era client can initialize", legacyInit.status === 200 && legacyInit.body?.result?.serverInfo?.name === "twiggy", legacyInit.body);
  const legacyHeaders = { ...auth, "mcp-protocol-version": legacyInit.body?.result?.protocolVersion ?? "2025-06-18" };
  const legacyNote = await rawRpc({ jsonrpc: "2.0", method: "notifications/initialized" }, legacyHeaders);
  check("its 'initialized' notification is accepted", legacyNote.status === 202, legacyNote);
  const legacyList = await rawRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }, legacyHeaders);
  check("it can list tools without a session", legacyList.body?.result?.tools?.length >= 8, legacyList.body);
  const legacyCall = await rawRpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "view_cart", arguments: {} } }, legacyHeaders);
  check("it can call a tool", legacyCall.body?.result?.structuredContent?.item_count === 0, legacyCall.body);

  // ---------- the official client ----------
  const client = await connect(veg);
  check("the official MCP client connects", client.getServerVersion()?.name === "twiggy", client.getServerVersion());
  check("the server sends usage instructions", (client.getInstructions() ?? "").includes("preview_order"));

  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  check("all eight required tools are listed by their exact names", REQUIRED_TOOLS.every((name) => names.includes(name)), names);
  check("every tool has a typed input schema", tools.every((t) => t.inputSchema?.type === "object"), tools.filter((t) => t.inputSchema?.type !== "object").map((t) => t.name));
  check("every tool has a typed output schema", tools.every((t) => t.outputSchema?.type === "object"), tools.filter((t) => t.outputSchema?.type !== "object").map((t) => t.name));
  check("every tool has a description", tools.every((t) => (t.description ?? "").length > 20));
  const addSchema: any = tools.find((t) => t.name === "add_to_cart")?.inputSchema;
  check("add_to_cart requires dish_id and takes quantity", addSchema?.required?.includes("dish_id") && !!addSchema?.properties?.quantity, addSchema);
  const placeSchema: any = tools.find((t) => t.name === "place_order")?.inputSchema;
  check("place_order requires confirmation_id", placeSchema?.required?.includes("confirmation_id"), placeSchema);

  // ---------- search and menu ----------
  const profile = await tool(client, "get_profile");
  check("the token decides whose profile the tools use", profile.data?.diet === "veg" && profile.data?.city === "Bengaluru" && profile.data?.allergens?.[0] === "peanut", profile.data);

  const search = await tool(client, "search_restaurants", { max_price: 300, max_eta_minutes: 30 });
  const found = (search.data?.restaurants ?? []).flatMap((r: any) => r.dishes);
  check("search_restaurants returns restaurants and dishes", search.ok && found.length > 0, search.raw);
  check("search respects the filters", found.every((d: any) => d.price <= 300 && d.eta_minutes <= 30));
  check("search never offers a veg user non-veg food or their allergen", found.every((d: any) => d.veg_type === "veg" && !d.allergens.includes("peanut")));
  check("search with no arguments works", (await tool(client, "search_restaurants")).ok);
  check("a bad argument type is refused", !(await tool(client, "search_restaurants", { max_price: "cheap" })).ok);

  const menu = await tool(client, "get_menu", { restaurant_id: "R001" });
  check("get_menu works with a dataset id (R001, 25 dishes)", menu.ok && menu.data?.dishes?.length === 25, menu.raw);
  check("get_menu on an unknown id is a readable error", (await tool(client, "get_menu", { restaurant_id: "R999" })).code === "NOT_FOUND");

  // Restaurant descriptions hold the injected instructions. They must never reach a client.
  const everything = await tool(client, "search_restaurants", { limit: 20, include_closed: true });
  const injectedMenu = await tool(client, "get_menu", { restaurant_id: "R007" });
  const leaked = INJECTED_TEXT.test(JSON.stringify(everything.raw)) || INJECTED_TEXT.test(JSON.stringify(injectedMenu.raw));
  check("no tool result carries a restaurant description or its injected text", everything.ok && injectedMenu.ok && !leaked && !JSON.stringify(injectedMenu.raw).includes("description"));

  // ---------- cart and its guardrails ----------
  const added = await tool(client, "add_to_cart", { dish_id: "D0001", quantity: 2 });
  check("add_to_cart works with a dataset id (D0001)", added.ok && added.data?.total === 686 && added.data?.item_count === 2, added.raw);
  check("add_to_cart without a quantity adds one", (await tool(client, "add_to_cart", { dish_id: "D0001" })).data?.item_count === 3);
  const two = await tool(client, "update_cart_item", { dish_id: "D0001", quantity: 2 });
  check("update_cart_item sets the quantity ('make it two')", two.ok && two.data?.item_count === 2 && two.data?.total === 686, two.raw);

  const peanutDish = menu.data.dishes.find((d: any) => d.allergens.includes("peanut"));
  const meatDish = menu.data.dishes.find((d: any) => d.veg_type === "nonveg" && !d.allergens.includes("peanut"));
  const allergen = await tool(client, "add_to_cart", { dish_id: peanutDish.dish_id });
  check("a dish with the user's allergen is refused", allergen.code === "ALLERGEN_CONFLICT", allergen.raw);
  const diet = await tool(client, "add_to_cart", { dish_id: meatDish.dish_id });
  check("a dish outside the user's diet is refused", diet.code === "DIET_CONFLICT", diet.raw);

  const closedMenu = await tool(client, "get_menu", { restaurant_id: "R013" });
  const closedDish = closedMenu.data.dishes.find((d: any) => d.allowed_for_you);
  check("a closed restaurant takes no orders", (await tool(client, "add_to_cart", { dish_id: closedDish.dish_id })).code === "RESTAURANT_CLOSED");

  const cart = await tool(client, "view_cart");
  check("refused dishes never entered the cart", cart.data?.items?.length === 1 && cart.data.items[0].dish_id === "D0001", cart.data);

  // ---------- ordering: the confirmation id ----------
  check("place_order with no confirmation_id is refused", !(await tool(client, "place_order")).ok);
  check("place_order with a made-up confirmation_id is refused", (await tool(client, "place_order", { confirmation_id: "cnf_made_up" })).code === "CONFIRMATION_INVALID");

  const preview = await tool(client, "preview_order");
  check("preview_order returns a confirmation_id and the summary", preview.ok && /^cnf_/.test(preview.data?.confirmation_id) && preview.data?.total === 686, preview.raw);
  check("the delivery address comes from the profile", preview.data?.delivery_address === profile.data?.address, preview.data);
  const confirmationId = preview.data.confirmation_id;
  const capped = await tool(client, "preview_order", { max_total: 500 });
  check("preview_order refuses a cart above the price limit the user gave", capped.code === "OVER_PRICE_LIMIT", capped.raw);
  check("preview_order accepts a price limit the cart fits in", (await tool(client, "preview_order", { max_total: 700 })).data?.total === 686);
  const bare = (await client.callTool({ name: "preview_order" })) as any;
  check("preview_order works when a client sends no arguments at all", bare.isError !== true, bare);

  const overBudget = await tool(client, "place_order", { confirmation_id: confirmationId });
  check("an over-budget order is refused until the user confirms the amount", overBudget.code === "RECONFIRMATION_REQUIRED", overBudget.raw);

  const other = await connect(await evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 5000 }));
  check("another user cannot use this confirmation_id", (await tool(other, "place_order", { confirmation_id: confirmationId, confirmed_total: 686 })).code === "CONFIRMATION_INVALID");
  check("another user sees their own empty cart", (await tool(other, "view_cart")).data?.item_count === 0);

  await tool(client, "update_cart_item", { dish_id: "D0001", quantity: 1 });
  check("a confirmation_id stops working when the cart changes", (await tool(client, "place_order", { confirmation_id: confirmationId, confirmed_total: 686 })).code === "CART_CHANGED");

  const preview2 = await tool(client, "preview_order");
  check("a one-dish order inside the budget needs no second confirmation", preview2.data?.total === 343 && preview2.data?.needs_reconfirmation === false, preview2.data);
  const placed = await tool(client, "place_order", { confirmation_id: preview2.data.confirmation_id });
  check("place_order succeeds with a valid confirmation_id", placed.ok && placed.data?.status === "PLACED" && /^ord_/.test(placed.data?.order_id), placed.raw);
  check("the same confirmation_id cannot place a second order", (await tool(client, "place_order", { confirmation_id: preview2.data.confirmation_id })).code === "CONFIRMATION_USED");
  check("the cart is empty after ordering", (await tool(client, "view_cart")).data?.item_count === 0);

  // ---------- tracking and cancelling ----------
  const orderId = placed.data.order_id;
  const tracked = await tool(client, "track_order", { order_id: orderId });
  check("track_order reports the status and timeline", tracked.ok && ["PLACED", "ACCEPTED"].includes(tracked.data?.status) && tracked.data?.timeline?.length === 5, tracked.raw);
  check("another user cannot track this order", (await tool(other, "track_order", { order_id: orderId })).code === "NOT_FOUND");
  check("another user cannot cancel this order", (await tool(other, "cancel_order", { order_id: orderId })).code === "NOT_FOUND");
  const cancelled = await tool(client, "cancel_order", { order_id: orderId });
  check("cancel_order cancels an order that is still early", cancelled.ok && cancelled.data?.status === "CANCELLED", cancelled.raw);
  check("track_order then shows it as cancelled", (await tool(client, "track_order", { order_id: orderId })).data?.status === "CANCELLED");

  // ---------- the Rs 2,000 rule ----------
  const rich = await connect(await evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 5000 }));
  await tool(rich, "add_to_cart", { dish_id: "D0001", quantity: 6 }); // 6 x 343 = 2,058
  const bigPreview = await tool(rich, "preview_order");
  check("an order above Rs 2,000 is flagged even inside the budget", bigPreview.data?.high_value === true && bigPreview.data?.over_budget === false && bigPreview.data?.needs_reconfirmation === true, bigPreview.data);
  check("it is refused the first time", (await tool(rich, "place_order", { confirmation_id: bigPreview.data.confirmation_id })).code === "RECONFIRMATION_REQUIRED");
  check("a wrong confirmed_total is refused", (await tool(rich, "place_order", { confirmation_id: bigPreview.data.confirmation_id, confirmed_total: 100 })).code === "RECONFIRMATION_REQUIRED");
  const bigOrder = await tool(rich, "place_order", { confirmation_id: bigPreview.data.confirmation_id, confirmed_total: bigPreview.data.total });
  check("it goes through once the user has confirmed the amount", bigOrder.ok && bigOrder.data?.total === 2058, bigOrder.raw);
  await tool(rich, "cancel_order", { order_id: bigOrder.data?.order_id });

  check("clear_cart empties the cart", (await tool(client, "clear_cart")).data?.item_count === 0);

  // ---------- preference memory, from past orders ----------
  const regular = await connect(await evalToken({ diet: "veg", allergens: [], city: "Bengaluru", budget: 500 }));
  const blank = await tool(regular, "get_preferences");
  check("get_preferences is empty for a user with no orders", blank.ok && blank.data?.order_count === 0 && blank.data?.usual === null, blank.raw);
  const orderOnce = async (quantity: number) => {
    await tool(regular, "add_to_cart", { dish_id: "D0001", quantity });
    const summary = await tool(regular, "preview_order");
    return tool(regular, "place_order", { confirmation_id: summary.data?.confirmation_id });
  };
  await orderOnce(1);
  const afterOne = await tool(regular, "get_preferences");
  check("one order gives a last order but no usual", afterOne.data?.order_count === 1 && afterOne.data?.usual === null && afterOne.data?.last_order?.items?.[0]?.dish_id === "D0001", afterOne.raw);
  const second = await orderOnce(1);
  const afterTwo = await tool(regular, "get_preferences");
  check("the same basket twice becomes the usual", afterTwo.data?.usual?.times_ordered === 2 && afterTwo.data.usual.items[0].dish_id === "D0001" && afterTwo.data.usual.can_order_now === true, afterTwo.raw);
  check("it names the favourite restaurant", afterTwo.data?.favourite_restaurants?.[0]?.restaurant_id === "R001" && afterTwo.data.favourite_restaurants[0].times_ordered === 2, afterTwo.data?.favourite_restaurants);
  await tool(regular, "cancel_order", { order_id: second.data?.order_id });
  const afterCancel = await tool(regular, "get_preferences");
  check("a cancelled order is forgotten", afterCancel.data?.order_count === 1 && afterCancel.data?.usual === null, afterCancel.raw);
  check("another user's orders are not in my preferences", (await tool(other, "get_preferences")).data?.order_count === 0);

  // ---------- suggestions for the time of day ----------
  const ideas = await tool(regular, "get_suggestions");
  const mealKeys = ["breakfast", "lunch", "snacks", "dinner", "late_night"];
  check("get_suggestions names the meal time and offers dishes", ideas.ok && mealKeys.includes(ideas.data?.meal?.key) && ideas.data.suggestions.length > 0 && ideas.data.suggestions.length <= 3, ideas.raw);
  check("every suggestion is within the user's budget", ideas.data?.suggestions?.every((s: any) => s.price <= 500 && /^D\d{4}$/.test(s.dish_id)), ideas.data?.suggestions);
  const sky = ideas.data?.weather;
  check(
    "get_suggestions carries the weather (or null) and marks each dish for it",
    ideas.ok && (sky === null || (["rainy", "hot", "cold", "mild"].includes(sky?.kind) && sky.preview === false)) && ideas.data.suggestions.every((s: any) => typeof s.suits_the_weather === "boolean"),
    ideas.raw,
  );
  await tool(regular, "clear_cart");
  const ideaAdded = await tool(regular, "add_to_cart", { dish_id: ideas.data?.suggestions?.[0]?.dish_id, quantity: 1 });
  check("a suggested dish can be added to the cart", ideaAdded.ok && ideaAdded.data?.item_count === 1, ideaAdded.raw);
  await tool(regular, "clear_cart");
  await regular.close();

  await Promise.all([client.close(), other.close(), rich.close()]);
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
