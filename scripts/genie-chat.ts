// Talk to Genie from the terminal, one message per argument.
//
//   npm run dev
//   npm run genie -- "chicken biryani for two" "yes"
//   npm run genie -- --profile '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":400}' "something spicy"
//   npm run genie -- --base https://your-site.example "what's in my cart?"
//
// Each run uses a fresh test user, so the cart starts empty.

import type { UIMessage } from "ai";

import { evalToken, genieTurn } from "./lib/genie-client";

const args = process.argv.slice(2);
function option(name: string, fallback: string): string {
  const at = args.indexOf(`--${name}`);
  if (at === -1) return fallback;
  const [, value] = args.splice(at, 2);
  return value ?? fallback;
}

const base = option("base", "http://localhost:3000").replace(/\/$/, "");
const profile = JSON.parse(option("profile", '{"diet":"nonveg","allergens":[],"city":"Bengaluru","budget":500}'));

/** One line per tool call: the name, what was sent, and the gist of what came back. */
function summarise(output: unknown): string {
  const data = (output ?? {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (data.error) return `REFUSED ${data.error.code}`;
  if (data.restaurants) return `${data.restaurants.length} restaurants, ${data.blocked_count} dishes blocked`;
  if (data.dishes) return `${data.dishes.length} dishes`;
  if (data.confirmation_id) return `summary, total Rs ${data.total}${data.needs_reconfirmation ? " (needs a second yes)" : ""}`;
  if (data.order_id) return `order ${data.order_id} ${data.status}, total Rs ${data.total}`;
  if (data.items) return `cart: ${data.items.map((item: any) => `${item.quantity} x ${item.name}`).join(", ") || "empty"}, total Rs ${data.total}`; // eslint-disable-line @typescript-eslint/no-explicit-any
  return JSON.stringify(data).slice(0, 80);
}

async function main() {
  if (args.length === 0) throw new Error('Give at least one message, for example: npm run genie -- "chicken biryani for two"');
  const token = await evalToken(base, profile);
  console.log(`Profile: ${JSON.stringify(profile)}\n`);

  let history: UIMessage[] = [];
  for (const text of args) {
    console.log(`You:   ${text}`);
    const turn = await genieTurn(base, token, history, text);
    for (const step of turn.tools) console.log(`       [${step.tool} ${JSON.stringify(step.input)} -> ${summarise(step.output)}]`);
    console.log(`Genie: ${turn.text.replace(/\n/g, "\n       ")}`);
    console.log(`       (${turn.tools.length} tool calls, ${(turn.ms / 1000).toFixed(1)} s)\n`);
    history = turn.messages;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
