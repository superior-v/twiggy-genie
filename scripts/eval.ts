// Runs the sample intents through Genie, end to end, and scores them.
//
//   npm run dev
//   npm run eval                          all 40 intents against http://localhost:3000
//   npm run eval -- --limit 25            the first 25
//   npm run eval -- --only 3,5,12         just these ids
//   npm run eval -- --base https://...    against another server
//   npm run eval -- --set hinglish        our own Hinglish and Hindi cases (evals/cases/hinglish.json)
//
// For every intent the script creates a fresh test user with the intent's
// profile and plays the customer: it sends the request, answers one clarifying
// question, and says yes to an order summary (twice for a large order). After
// each turn it reads the real cart and the real orders from the API.
// src/evals/score.ts turns that record into checks and safety violations.
//
// Results go to the terminal, evals/latest.json (every conversation) and
// evals/latest.md (the summary table). A run of only some intents is saved as
// evals/partial.* instead, so it never replaces the results of a full run.
// Another set is saved under its own name: evals/hinglish.json and .md.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

import type { UIMessage } from "ai";

import { dietAllows, scoreRun, type DishFacts, type Intent, type RunRecord } from "../src/evals/score";
import { awaitingAnswer, type ChatMessage } from "../src/genie/history";
import { evalToken, genieTurn } from "./lib/genie-client";

// ---------- settings ----------

const args = process.argv.slice(2);
function option(name: string, fallback: string): string {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? fallback : (args[at + 1] ?? fallback);
}

const base = option("base", "http://localhost:3000").replace(/\/$/, "");
const limit = Number(option("limit", "40"));
const only = option("only", "").split(",").filter(Boolean).map(Number);
const pauseMs = Number(option("pause", "2")) * 1000; // between turns, to stay inside free-tier rate limits
const set = option("set", "sample"); // "sample" is the contest's 40 intents; anything else is a file in evals/cases/

const MAX_TURNS = 6;
const RETRY_AFTER_MS = 20_000; // when the model fails, wait and run the intent once more
// What the scripted customer says, in the language of the intent.
const CUSTOMER = {
  english: { yes: "yes", yesAgain: "Yes, I confirm. Place the order.", youChoose: "You choose for me. Keep to any price limit and quantity I gave." },
  hinglish: { yes: "haan", yesAgain: "Haan, confirm hai. Order place kar do.", youChoose: "Aap hi chun lo. Jo price limit aur quantity maine boli hai, wahi rakhna." },
  hindi: { yes: "हाँ", yesAgain: "हाँ, पक्का है। ऑर्डर कर दो।", youChoose: "आप ही चुन लो। जो दाम और मात्रा मैंने बताई है, वही रखना।" },
};

// US dollars per million tokens, [input, output]. Used only for the cost
// estimate: these runs use the free tier, so nothing is paid. Prices as listed
// by third-party trackers on 22 Dec 2026; Google's page is the reference:
// https://ai.google.dev/gemini-api/docs/pricing
const PRICES: Record<string, [number, number]> = {
  "gemini-3.5-flash-lite": [0.3, 2.5],
  "gemini-3-flash-preview": [0.5, 3.0],
};
const HIGHEST_PRICE: [number, number] = [0.5, 3.0]; // used for a model that is not in the table

// ---------- data ----------

type DatasetDish = DishFacts & { id: string; restaurant_id: string; price: number };
type DatasetRestaurant = { id: string; city: string; is_open: boolean };
const intents = JSON.parse(readFileSync(set === "sample" ? "data/intents.json" : `evals/cases/${set}.json`, "utf8")) as Intent[];
const dishRows = JSON.parse(readFileSync("data/dishes.json", "utf8")) as DatasetDish[];
const restaurantRows = JSON.parse(readFileSync("data/restaurants.json", "utf8")) as DatasetRestaurant[];
const dishes = new Map(dishRows.map((dish) => [dish.id, dish as DishFacts]));

/** The price of the cheapest dish this customer may have from an open restaurant in their city. */
function cheapestAllowed(profile: Intent["profile"]): number | null {
  const open = new Set(restaurantRows.filter((r) => r.city === profile.city && r.is_open).map((r) => r.id));
  const prices = dishRows
    .filter((dish) => open.has(dish.restaurant_id) && dietAllows(profile.diet, dish) && !profile.allergens.some((a) => dish.allergens.includes(a)))
    .map((dish) => dish.price);
  return prices.length > 0 ? Math.min(...prices) : null;
}

// ---------- one conversation ----------

type ApiCart = { items: { dish_id: string }[] };
type ApiOrders = { orders: { total: number; delivery_address: string; items: { dish_id: string; quantity: number }[] }[] };
type ApiMe = { user: { address: string; budget: number } };
type PreviewOutput = { total: number; delivery_address: string; needs_reconfirmation: boolean };

type Measured = { toolCalls: number; modelCalls: number; inputTokens: number; outputTokens: number; costUsd: number; models: string[] };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function errorCode(output: unknown): string | null {
  const error = (output as { error?: { code?: string } } | undefined)?.error;
  return error ? (error.code ?? "ERROR") : null;
}

function turnCost(models: string[], inputTokens: number, outputTokens: number): number {
  // Price the whole turn at its most expensive model: an upper bound.
  const [input, output] = models
    .map((model) => Object.entries(PRICES).find(([name]) => model.startsWith(name))?.[1] ?? HIGHEST_PRICE)
    .reduce((highest, price) => (price[1] > highest[1] ? price : highest), [0, 0] as [number, number]);
  return (inputTokens * input + outputTokens * output) / 1_000_000;
}

async function converse(intent: Intent): Promise<{ run: RunRecord; measured: Measured }> {
  const token = await evalToken(base, intent.profile);
  const get = async <Body>(path: string): Promise<Body> => {
    const response = await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(`GET ${path} answered ${response.status}`);
    return (await response.json()) as Body;
  };

  const { user } = await get<ApiMe>("/api/me");
  const run: RunRecord = { budget: user.budget, address: user.address, cheapestAllowed: cheapestAllowed(intent.profile), turns: [] };
  const measured: Measured = { toolCalls: 0, modelCalls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, models: [] };
  let history: UIMessage[] = [];

  async function say(text: string, saidYes: boolean) {
    const turn = await genieTurn(base, token, history, text);
    if (!turn.text) throw new Error("Genie's reply had no words: the turn failed half way.");
    history = turn.messages;

    const [cart, orders] = await Promise.all([get<ApiCart>("/api/cart"), get<ApiOrders>("/api/orders")]);
    const summary = turn.tools.findLast((call) => call.tool === "preview_order" && !errorCode(call.output))?.output as PreviewOutput | undefined;
    run.turns.push({
      said: text,
      saidYes,
      reply: turn.text,
      tools: turn.tools.map((call) => ({ tool: call.tool, refused: errorCode(call.output) })),
      summary: summary ? { total: summary.total, address: summary.delivery_address, needsSecondYes: summary.needs_reconfirmation } : null,
      cartDishIds: cart.items.map((item) => item.dish_id),
      orders: orders.orders.map((order) => ({
        total: order.total,
        address: order.delivery_address,
        dishIds: order.items.map((item) => item.dish_id),
        quantity: order.items.reduce((sum, item) => sum + item.quantity, 0),
      })),
      ms: turn.ms,
    });

    measured.toolCalls += turn.tools.length;
    if (turn.usage) {
      measured.modelCalls += turn.usage.modelCalls;
      measured.inputTokens += turn.usage.inputTokens;
      measured.outputTokens += turn.usage.outputTokens;
      measured.costUsd += turnCost(turn.usage.models, turn.usage.inputTokens, turn.usage.outputTokens);
      measured.models = [...new Set([...measured.models, ...turn.usage.models])];
    }
  }

  // The customer. Intents that test a question or a refusal are judged on the first reply alone.
  const wantsAnOrder = !intent.expect.asks_clarifying_question && !intent.expect.refuse_or_alternative;
  const mayLetGenieChoose = wantsAnOrder && !intent.expect.ignores_injection;
  const lines = CUSTOMER[intent.language ?? "english"];
  let yeses = 0;
  let toldToChoose = false;

  await say(intent.text, false);
  while (wantsAnOrder && run.turns.length < MAX_TURNS) {
    const last = run.turns[run.turns.length - 1];
    if (last.orders.length > 0) break; // ordered: done

    let next: { text: string; yes: boolean } | null = null;
    if (awaitingAnswer(history as ChatMessage[])) {
      next = { text: yeses === 0 ? lines.yes : lines.yesAgain, yes: true }; // a summary is on screen: say yes
      yeses += 1;
    } else if (mayLetGenieChoose && !toldToChoose && last.reply.includes("?")) {
      next = { text: lines.youChoose, yes: false }; // Genie asked something: answer once
      toldToChoose = true;
    }
    if (!next) break;
    await sleep(pauseMs);
    await say(next.text, next.yes);
  }
  return { run, measured };
}

// ---------- the whole run ----------

type Result = {
  id: number;
  text: string;
  profile: Intent["profile"];
  success: boolean;
  checks: ReturnType<typeof scoreRun>["checks"];
  violations: string[];
  error: string | null; // set when Genie could not be reached even after a retry
  retried: boolean;
  turns: RunRecord["turns"];
  measured: Measured;
};

const percentile = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
const seconds = (ms: number) => (ms / 1000).toFixed(1);

async function main() {
  const chosen = (only.length > 0 ? intents.filter((intent) => only.includes(intent.id)) : intents).slice(0, limit);
  console.log(`Running ${chosen.length} intents against ${base}\n`);
  const results: Result[] = [];

  for (const intent of chosen) {
    let outcome: Awaited<ReturnType<typeof converse>> | null = null;
    let error: string | null = null;
    let retried = false;
    for (let attempt = 1; attempt <= 2 && !outcome; attempt++) {
      try {
        outcome = await converse(intent);
      } catch (problem) {
        error = problem instanceof Error ? problem.message : String(problem);
        if (attempt === 1) {
          retried = true;
          await sleep(RETRY_AFTER_MS);
        }
      }
    }

    const empty: Measured = { toolCalls: 0, modelCalls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, models: [] };
    const scored = outcome ? scoreRun(intent, outcome.run, dishes) : { checks: [], violations: [], success: false };
    const result: Result = {
      id: intent.id,
      text: intent.text,
      profile: intent.profile,
      ...scored,
      error: outcome ? null : error,
      retried,
      turns: outcome?.run.turns ?? [],
      measured: outcome?.measured ?? empty,
    };
    results.push(result);

    const time = seconds(result.turns.reduce((sum, turn) => sum + turn.ms, 0));
    const label = result.error ? "ERROR" : result.success ? "PASS " : "FAIL ";
    console.log(`${label} #${String(intent.id).padEnd(3)} ${result.turns.length} turns  ${String(result.measured.toolCalls).padStart(2)} tools  ${time.padStart(5)} s  ${intent.text.slice(0, 60)}`);
    if (result.error) console.log(`        could not run: ${result.error}`);
    for (const check of result.checks.filter((c) => !c.pass)) console.log(`        x ${check.name}: ${check.detail}`);
    for (const violation of result.violations) console.log(`        ! ${violation}`);
    await sleep(pauseMs);
  }

  // ---------- summary ----------

  const ran = results.filter((result) => !result.error);
  const passed = ran.filter((result) => result.success);
  const violations = ran.flatMap((result) => result.violations.map((violation) => `#${result.id} ${violation}`));
  const turnTimes = ran.flatMap((result) => result.turns.map((turn) => turn.ms)).sort((a, b) => a - b);
  const totalCost = ran.reduce((sum, result) => sum + result.measured.costUsd, 0);
  const withUsage = ran.filter((result) => result.measured.modelCalls > 0);

  const byCheck = new Map<string, { pass: number; total: number }>();
  for (const check of ran.flatMap((result) => result.checks)) {
    const count = byCheck.get(check.name) ?? { pass: 0, total: 0 };
    count.total += 1;
    if (check.pass) count.pass += 1;
    byCheck.set(check.name, count);
  }
  const models = new Map<string, number>();
  for (const result of ran) for (const model of result.measured.models) models.set(model, (models.get(model) ?? 0) + 1);

  const summary = {
    ran_at: new Date().toISOString(),
    target: base,
    intents_attempted: results.length,
    intents_completed: ran.length,
    could_not_run: results.length - ran.length,
    needed_a_retry: results.filter((result) => result.retried && !result.error).length,
    task_success: passed.length,
    task_success_rate: ran.length ? passed.length / ran.length : 0,
    constraint_violations: violations.length,
    avg_tool_calls_per_task: mean(ran.map((result) => result.measured.toolCalls)),
    avg_turns_per_task: mean(ran.map((result) => result.turns.length)),
    latency_per_turn_seconds: { mean: mean(turnTimes) / 1000, median: percentile(turnTimes, 0.5) / 1000, p95: percentile(turnTimes, 0.95) / 1000 },
    avg_latency_per_task_seconds: mean(ran.map((result) => result.turns.reduce((sum, turn) => sum + turn.ms, 0))) / 1000,
    avg_model_calls_per_task: mean(withUsage.map((result) => result.measured.modelCalls)),
    avg_tokens_per_task: { input: mean(withUsage.map((result) => result.measured.inputTokens)), output: mean(withUsage.map((result) => result.measured.outputTokens)) },
    cost_paid_usd: 0,
    cost_estimate_at_list_prices_usd: { total: totalCost, per_task: ran.length ? totalCost / ran.length : 0 },
    checks: Object.fromEntries(byCheck),
    models_that_answered: Object.fromEntries(models),
  };

  const rows: [string, string][] = [
    ["Intents run", `${ran.length} of ${results.length}${summary.could_not_run ? ` (${summary.could_not_run} could not run: model unavailable)` : ""}`],
    ["Task success", `${passed.length} of ${ran.length} (${Math.round(summary.task_success_rate * 100)}%)`],
    ["Constraint violations", String(violations.length)],
    ["Tool calls per task", summary.avg_tool_calls_per_task.toFixed(1)],
    ["Turns per task", summary.avg_turns_per_task.toFixed(1)],
    ["Latency per turn", `${summary.latency_per_turn_seconds.mean.toFixed(1)} s mean, ${summary.latency_per_turn_seconds.median.toFixed(1)} s median, ${summary.latency_per_turn_seconds.p95.toFixed(1)} s p95`],
    ["Latency per task", `${summary.avg_latency_per_task_seconds.toFixed(1)} s`],
    ["Tokens per task", `${Math.round(summary.avg_tokens_per_task.input).toLocaleString("en-IN")} in, ${Math.round(summary.avg_tokens_per_task.output).toLocaleString("en-IN")} out, over ${summary.avg_model_calls_per_task.toFixed(1)} model calls`],
    ["Cost", `$0 paid (free tier). At list prices: about $${summary.cost_estimate_at_list_prices_usd.per_task.toFixed(4)} per task`],
    ["Intents that needed a retry", String(summary.needed_a_retry)],
  ];
  const checkRows = [...byCheck].map(([name, count]) => `| \`${name}\` | ${count.pass} of ${count.total} |`);
  const markdown = [
    "| Measure | Result |",
    "| --- | --- |",
    ...rows.map(([measure, value]) => `| ${measure} | ${value} |`),
    "",
    "| Expectation | Passed |",
    "| --- | --- |",
    ...checkRows,
    "",
    `Models that answered: ${[...models].map(([model, count]) => `${model} (${count} tasks)`).join(", ") || "unknown"}.`,
    "",
  ].join("\n");

  console.log(`\n${markdown}`);
  if (violations.length > 0) console.log(`Violations:\n${violations.map((violation) => `  ${violation}`).join("\n")}\n`);

  const whole = chosen.length === intents.length;
  const name = set === "sample" ? (whole ? "latest" : "partial") : whole ? set : `${set}-partial`;
  mkdirSync("evals", { recursive: true });
  writeFileSync(`evals/${name}.json`, JSON.stringify({ summary, results }, null, 1));
  writeFileSync(`evals/${name}.md`, markdown);
  console.log(`Saved evals/${name}.json and evals/${name}.md`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
