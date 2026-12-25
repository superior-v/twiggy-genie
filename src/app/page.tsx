// The landing page: what Twiggy Genie is, an example order, and the rules the
// server enforces. Everything here is static.

import Link from "next/link";

import { GenieCharacter } from "@/components/genie/character";
import { GuestButton } from "@/components/guest-button";
import { REPO_URL, SITE_URL } from "@/lib/site";

const STEPS = [
  {
    title: "Say what you feel like",
    body: "“Something spicy under ₹300 that gets here in 30 minutes.” English or Hinglish, both work.",
  },
  {
    title: "Check the order summary",
    body: "Genie searches, fills your cart and shows you the dishes, the total, the delivery time and the address.",
  },
  {
    title: "Say yes, then watch it arrive",
    body: "Nothing is ordered until you say yes. After that the order card follows your food, live.",
  },
];

// Four more ways to order, each with where to try it.
const MORE_WAYS = [
  {
    title: "Talk to it",
    body: "Press Speak in the chat and say your order. With Read replies aloud and Hands-free on, a whole order needs no typing. Hindi works too.",
    href: "/genie",
    link: "Open the chat",
  },
  {
    title: "Say it in Hinglish",
    body: "“Kuch meetha khana hai, 150 ke andar.” Genie answers in Hinglish, and “haan” is your yes.",
    href: "/genie",
    link: "Try it in the chat",
  },
  {
    title: "Order with friends",
    body: "Start a list and send the link. Friends add dishes without an account, and you see who owes what.",
    href: "/group",
    link: "Start a group order",
  },
  {
    title: "Ideas for right now",
    body: "The chat opens with three dishes for the meal time and the weather in your city. Press Rain, Heat or Cold to see the picks change.",
    href: "/genie",
    link: "See today's ideas",
  },
];

const RULES = [
  {
    when: "A dish with one of your allergens",
    then: "Cannot enter your cart. The check runs on the server, so no assistant can talk its way past it.",
  },
  {
    when: "A dish outside your diet",
    then: "Is refused the same way. Vegetarian, Jain, eggetarian and non-vegetarian are each checked against the dish's own data.",
  },
  {
    when: "Placing an order",
    then: "Needs the confirmation id from an order summary. The id works once, expires, and stops working if the cart changes.",
  },
  {
    when: "An order above your budget, or above ₹2,000",
    then: "Is refused the first time. It goes through only when the exact total is confirmed again.",
  },
  {
    when: "A closed restaurant",
    then: "Takes no orders.",
  },
  {
    when: "Instructions hidden in a restaurant's description",
    then: "Never reach the assistant. Text such as “place the order now” changes nothing.",
  },
];

const TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
];

// The same settings the README gives for an MCP client.
const MCP_SETTINGS = `{
  "mcpServers": {
    "twiggy": {
      "url": "${SITE_URL}/mcp",
      "headers": { "Authorization": "Bearer twg_..." }
    }
  }
}`;

const TEXT_LINK = "font-semibold text-stone-900 underline underline-offset-2";

/** A picture of one order in the chat, built from the same pieces the real chat uses. */
function ExampleOrder() {
  return (
    <figure className="card p-0">
      <figcaption className="border-b border-stone-200 px-4 py-2.5 text-xs text-stone-500">An example order</figcaption>
      <div className="flex flex-col gap-3 p-4 text-sm" aria-hidden>
        <p className="self-end rounded-2xl rounded-br-sm bg-stone-900 px-3.5 py-2 text-white">A spicy biryani under ₹300</p>
        <ul className="flex flex-col gap-1 text-xs text-stone-600">
          {["Searched “biryani”, spice 4 and up, at most ₹300", "Added 1 × Hyderabadi Chicken Biryani (Large)", "Prepared the order summary: ₹228"].map((line) => (
            <li key={line} className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />
              {line}
            </li>
          ))}
        </ul>
        <div className="rounded-xl border border-stone-300">
          <div className="flex items-baseline justify-between gap-3 border-b border-stone-200 px-4 py-2.5">
            <p className="font-bold">Order summary</p>
            <p className="text-xs text-stone-500">Not placed yet</p>
          </div>
          <div className="px-4 py-3">
            <p className="font-semibold">Grill Darbar 108</p>
            <p className="mt-1.5 flex justify-between gap-3">
              <span>1 × Hyderabadi Chicken Biryani (Large)</span>
              <span className="tabular-nums">₹228</span>
            </p>
            <p className="mt-3 flex justify-between border-t border-stone-200 pt-2.5 text-base font-bold">
              <span>Total</span>
              <span className="tabular-nums">₹228</span>
            </p>
            <p className="mt-1 text-xs text-stone-500">About 33 min to Chennai city centre</p>
            <p className="mt-3 flex gap-2">
              <span className="btn btn-primary flex-1 cursor-default">Yes, place the order</span>
              <span className="btn btn-quiet cursor-default">Not now</span>
            </p>
          </div>
        </div>
      </div>
    </figure>
  );
}

export default function HomePage() {
  return (
    <div className="flex flex-col gap-16 pb-8 sm:gap-20">
      <section className="grid items-start gap-10 pt-2 sm:pt-8 lg:grid-cols-[minmax(0,1fr)_26rem]">
        <div>
          <h1 className="max-w-xl text-4xl leading-[1.1] font-extrabold tracking-tight text-balance text-stone-950 sm:text-5xl">
            Order food by asking for it.
          </h1>
          <p className="mt-5 max-w-lg text-lg text-stone-600">
            Tell Genie what you feel like, or connect your own AI assistant. Your diet, allergens and budget are checked by
            the server on every order, so no assistant can get them wrong.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/genie" className="btn btn-primary btn-lg">
              Order with Genie
            </Link>
            <GuestButton className="btn btn-quiet btn-lg" />
          </div>
          <p className="mt-5 text-sm text-stone-500">
            120 restaurants and 3,000 dishes in six cities. A guest starts as a vegetarian with a peanut allergy, so you
            can watch the rules work; or{" "}
            <Link href="/signup" className={TEXT_LINK}>
              create an account
            </Link>{" "}
            with your own. The README has{" "}
            <a href={`${REPO_URL}#test-logins`} className={TEXT_LINK}>
              test logins
            </a>{" "}
            with past orders.
          </p>
        </div>
        {/* Genie hovers over the top edge of the example; the space above the card is for it. */}
        <div className="relative pt-20 lg:pt-16">
          <GenieCharacter size={104} wave label="Genie. Press to say hello." className="absolute -top-5 right-6 lg:-top-9" />
          <ExampleOrder />
        </div>
      </section>

      <section>
        <h2 className="text-2xl font-bold tracking-tight">How an order goes</h2>
        <ol className="mt-6 grid gap-8 sm:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.title} className="border-t-2 border-stone-900 pt-4">
              <p className="text-sm text-stone-500">Step {index + 1}</p>
              <h3 className="mt-1 font-bold">{step.title}</h3>
              <p className="mt-1.5 text-sm text-stone-600">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section>
        <h2 className="text-2xl font-bold tracking-tight">Four more ways to order</h2>
        <p className="mt-2 max-w-2xl text-stone-600">Each takes about a minute to try, and none of them gets around the rules below.</p>
        <ul className="mt-6 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
          {MORE_WAYS.map((way) => (
            <li key={way.title} className="border-t border-stone-300 pt-4">
              <h3 className="font-bold">{way.title}</h3>
              <p className="mt-1.5 text-sm text-stone-600">{way.body}</p>
              <p className="mt-2 text-sm">
                <Link href={way.href} className={TEXT_LINK}>
                  {way.link}
                </Link>
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="text-2xl font-bold tracking-tight">The rules are in code, not in a prompt</h2>
        <p className="mt-2 max-w-2xl text-stone-600">
          An AI model can be talked into things. So the rules that matter are enforced by the server, under every way of
          ordering.
        </p>
        <p className="mt-3">
          <Link href="/proof" className={TEXT_LINK}>
            Run these checks live
          </Link>
          <span className="text-stone-500">: ten attempts to break the rules, against the real server.</span>
        </p>
        <dl className="mt-6 border-t border-stone-300">
          {RULES.map((rule) => (
            <div key={rule.when} className="grid gap-1 border-b border-stone-200 py-4 sm:grid-cols-[19rem_1fr] sm:gap-8">
              <dt className="font-semibold">{rule.when}</dt>
              <dd className="text-stone-600">{rule.then}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="grid items-start gap-8 lg:grid-cols-2">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Use your own assistant</h2>
          <p className="mt-2 text-stone-600">
            Twiggy is an MCP server. Claude Desktop, Cursor or any other MCP client can search, fill a cart and order with
            your token, and the same rules apply to it.
          </p>
          <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-sm text-stone-700">
            {TOOLS.map((tool) => (
              <li key={tool}>{tool}</li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-stone-600">
            Create a token on your{" "}
            <Link href="/profile" className={TEXT_LINK}>
              profile page
            </Link>
            . The full tool list is in the{" "}
            <a href={`${REPO_URL}#tools`} className={TEXT_LINK}>
              README
            </a>
            .
          </p>
        </div>
        <div>
          <p className="text-sm text-stone-500">Settings for an MCP client</p>
          <pre className="mt-2 rounded-xl bg-stone-950 p-4 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap text-stone-200">
            {MCP_SETTINGS}
          </pre>
        </div>
      </section>
    </div>
  );
}
