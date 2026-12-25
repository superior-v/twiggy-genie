# Twiggy Genie

Order food from any AI assistant, over MCP. Entry for India AI Open, Round 2 (AI Engineer, Build).

**Live:** https://twiggy-genie-blond-nine.vercel.app

Three pieces:

1. **Twiggy Commerce API**: restaurants, menus, carts, orders and an order-status simulator, seeded from the dataset in `data/`.
2. **Twiggy MCP server** at `/mcp`: Streamable HTTP, one bearer token per user.
3. **Genie**: Twiggy's own web chat agent, which uses the same MCP tools.

## Status

Everything in the brief is built and live: the six mandatory items, the three good-to-have items and the four bonus items. The table says what each one is and where to find it. [Try the bonus features](#try-the-bonus-features) gives the exact clicks for the four bonus items.

| Requirement | Status |
| --- | --- |
| M1 Auth and profile | Live: sign-up, login, logout, profile page, API tokens. **Try it without an account** starts a guest session in one click |
| M2 Commerce API | Live: search with filters and ETA, menus, cart, order lifecycle, closed-restaurant rule |
| M3 MCP server | Live at `/mcp`: the eight required tools plus five more, typed input and output schemas, one bearer token per user. Checked with MCP Inspector and two versions of the official client. |
| M4 Genie agent | Live at `/genie`: multi-turn chat over the same MCP tools ("make it two", "swap the paneer for something less spicy"), one clarifying question when a request is too vague, and it always shows the order summary and waits for a yes. Checked by hand with 14 scripted conversations and in a browser; the measured eval is M6. |
| M5 Guardrails in code | Enforced in the services under both the REST API and the MCP tools: allergens, diet, confirmation id, reconfirmation above the budget or Rs 2,000, and a price limit the customer gives for one order (`max_total`). Injected restaurant text is never returned. Genie adds two checks in code: an order is placed only after the customer saw the summary and said yes, and a price limit the customer typed cannot be dropped by the model in the same turn. |
| M6 Evals | Done: `npm run eval` runs all 40 sample intents end to end and reports task success, constraint violations, tool calls, latency and cost. Latest full run (25 Dec): 40 of 40 tasks, 0 constraint violations. A second set of nine Hinglish and Hindi requests: 9 of 9. See [Evals](#evals) for the runs and what each one changed. |
| G1 Streaming and tool-call trace | Live: replies stream, and each tool call shows as a readable line that opens to its exact input and output |
| G2 Preference memory | Live: Genie offers "your usual from ...?", and "my usual" or "same as last time" goes straight to an order summary. Worked out from past orders each time; nothing extra is stored. Also an MCP tool, `get_preferences`. |
| G3 Live order tracking | Live: the server pushes each status change to the order card in the chat over server-sent events (`GET /api/orders/{id}/events`). A cancellation shows within about 4 seconds. If the stream cannot be used, the card falls back to asking every 3 seconds. |
| Bonus: suggestions by time of day and weather | Live: breakfast, lunch, snack, dinner or late-night ideas, with the first place kept for a dish that suits the weather in the user's city (rain, heat or cold, read from Open-Meteo). All picked in code from what the user can order. On the chat start screen, in Genie's answers ("what do you recommend?", "I'm hungry") and as the MCP tool `get_suggestions`. If the weather cannot be read, the ideas go by the time of day alone. |
| Bonus: Hinglish | Live: Genie understands requests in Hinglish ("kuch meetha khana hai, 150 ke andar", "do kar do") and answers in Hinglish, and the yes/no check before an order reads "haan" and "nahi" too. Measured by its own eval set: `npm run eval -- --set hinglish` runs nine requests in Hinglish and in Hindi script and checks that every reply is in the customer's language. Latest run: 9 of 9, after a first run of 7 of 9 found order summaries ending in English. See [Hinglish and Hindi set](#hinglish-and-hindi-set). |
| Bonus: voice ordering | Live in Chrome, Edge and Safari: a **Speak** button turns what you say into a chat message, and **Read replies aloud** reads Genie's answers. With **Hands-free** on, the microphone opens again after each reply, so a whole order can be made by talking, until you say "stop". You can speak English or Hindi. A spoken "yes" goes through the same server check as a typed one. Uses the browser's own speech features; Firefox has no speech recognition, so the button is hidden there |
| Extra: live safety checks | Live at [/proof](https://twiggy-genie-blond-nine.vercel.app/proof): one button tries ten things the rules forbid (an allergen, an off-diet dish, a closed restaurant, a made-up, stale, stolen and reused confirmation id, someone else's order, a large order with one yes, hidden instructions) against the real server, and shows what it answered. No model is involved |
| Extra: Genie, the character | Live: a small drawn robot-genie whose face follows what is really happening. It listens while the microphone is open, thinks while the model works, talks while the reply arrives, cheers when an order is placed, looks sorry when a dish is refused, and covers its eyes while you type a password. Its eyes follow the pointer, and pressing it on the chat's start screen gives a tip |
| Extra: quick replies and phone layout | Live: short suggestions above the message box that fit the moment ("Show me the order summary" when the cart has dishes, "Where is my order?" after an order; none while a summary waits for your yes). On a phone the top bar folds into a menu and the chat links to the cart below it |
| Extra: your orders | Live at `/orders`: orders on their way update by themselves, and **Order again** puts a past order back in the cart through the same checks. Nothing is placed without a summary and a yes |
| Bonus: group orders | Live: **Order with friends** gives a link; friends add dishes from the restaurant's menu without an account, and the host moves the list into their own cart. Each dish enters the cart through the same checks as any other, and the host still gets an order summary and has to say yes. The page also shows **who owes what**, one line per person, which can be copied into a group chat |

## Test logins

The quickest way in needs no login: on the home page press **Try it without an account**. You get a guest account (a vegetarian with a peanut allergy in Bengaluru, which you can change on the profile page). Logging out deletes it. A guest has no past orders, so to see the memory use a demo account.

Three demo accounts are on the live site. Log in at [/login](https://twiggy-genie-blond-nine.vercel.app/login), then open **Ask Genie**.

| Email | Password | Profile | Past orders |
| --- | --- | --- | --- |
| `asha.demo@example.com` | `twiggy-demo-2026` | Vegetarian, peanut allergy, Bengaluru, budget ₹500 | 4, with a usual |
| `rahul.demo@example.com` | `twiggy-demo-2026` | Non-vegetarian, Hyderabad, budget ₹1,000 | 3, with a usual |
| `meera.demo@example.com` | `twiggy-demo-2026` | Jain, gluten allergy, Mumbai, budget ₹400 | none |

Things to try: as Asha, click **Your usual**, or ask for "Peanut Chikki" (she is allergic to peanuts, and every Peanut Chikki in Bengaluru contains them). As Rahul, say "I'm hungry". As Meera, ask for "Pav Bhaji" (no Pav Bhaji in Mumbai is Jain-friendly). The allergen and diet rules are enforced by the cart, whatever the model says.

The accounts are shared, so someone else may have changed the cart or the profile. `npm run db:seed-demo` puts them back. You can also create your own account at /signup, or get a token for a fresh user from `POST /api/eval/token`.

## Try the bonus features

Each takes about a minute. Start on the [live site](https://twiggy-genie-blond-nine.vercel.app) with **Try it without an account**, which opens the chat as a guest.

| Bonus feature | What to do | What you should see |
| --- | --- | --- |
| Suggestions by time of day and weather | Look at the chat before you type anything. Then press **Rain**, **Heat** or **Cold** under the list. Then type `what do you recommend?` | A list such as "Lunch ideas", with the time in India and the weather in your city ("Clear, 28°C in Bengaluru"). The buttons show what the picks would be in that weather, with the dish chosen for it marked "Good in the rain". Genie offers the same dishes. |
| Hinglish | Type `kuch meetha khana hai, 150 ke andar`. When the order summary shows, answer `haan`. | Genie answers in Hinglish, keeps the total under Rs 150, and places the order only after the "haan". Hindi script works too: `मुझे मसाला डोसा चाहिए`. |
| Voice ordering | In Chrome or Edge press **Speak**, allow the microphone and say "what is in my cart". Tick **Read replies aloud**, then **Hands-free**, and order something by voice. | Your words appear in the message box and are sent when you stop. Replies are read out, and with Hands-free the microphone opens again after each reply. Say "stop" to end. |
| Group orders | Press **Order with friends**, press **Start here** beside a restaurant, then **Copy the link**. Open the link in a private window, type a name and press **Add** beside a dish. | Back on your own page the dish appears within five seconds under that name, with what each person owes. **Move to my cart** puts the list in your cart through the same checks as any other dish. |

The weather part needs an outside service ([Open-Meteo](https://open-meteo.com/)). If it cannot be reached, the list shows the time only, and the three buttons still work because a preview looks nothing up.

## Stack

- Next.js 16 (App Router) and TypeScript, hosted on Vercel in the Singapore region
- Postgres on Neon, with Drizzle for queries and migrations
- MCP server built with the official TypeScript SDK (`@modelcontextprotocol/server`), stateless, one fresh server per request
- Genie: the AI SDK (`ai` 7) with Gemini free-tier models, connected to the MCP server through the official MCP client
- Weather for the suggestions: [Weather data by Open-Meteo.com](https://open-meteo.com/), used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). No key; only a city's centre point is sent

## Setup

Needs Node 22 and a Postgres database (a free Neon project works).

```bash
npm install
cp .env.example .env.local   # then fill in DATABASE_URL and GEMINI_API_KEY
npm run db:migrate           # create the tables
npm run db:seed              # load 120 restaurants and 3,000 dishes
npm run db:seed-demo         # optional: the three demo accounts above, with past orders
npm run dev                  # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm test` | 213 unit tests: the rules, the search logic checked against the dataset, the memory summary, the order event stream, the time-of-day and weather suggestions, reading the weather (with a stand-in for the outside service), the MCP tool list, Genie's confirmation and price-limit checks and its memory text, the character's moods and the quick replies, and the eval scorer |
| `npm run check:api` | 106 end-to-end checks against a running server. Add `-- https://twiggy-genie-blond-nine.vercel.app` to check the live site. |
| `npm run check:mcp` | 66 end-to-end checks of the MCP server, using the official MCP client. Takes the same optional URL. |
| `npm run genie -- "message" "next message"` | Talk to Genie from the terminal as a fresh test user. Needs a running server and `GEMINI_API_KEY`. |
| `npm run eval` | Run the 40 sample intents through Genie and score them. Needs a running server and `GEMINI_API_KEY`. Takes about 10 minutes. |
| `npm run typecheck` | TypeScript |
| `npm run lint` | ESLint |

The data model and design decisions are in [ARCHITECTURE.md](ARCHITECTURE.md).

If `npm test` stops with "Cannot find native binding" after you install a package, that is a known npm bug with optional dependencies. Delete `node_modules` and `package-lock.json` and run `npm install` again.

## Genie

Genie is the chat at `/genie` (log in first). Tell it what you want in English or Hinglish; it searches, fills the cart, shows an order summary and waits for your yes.

- **Same tools as outside assistants.** Genie is an MCP client of the Twiggy MCP server, over an in-memory connection. It has no private way to reach the cart or orders.
- **Asks before it orders, in code.** `place_order` goes through a check (`src/genie/confirmation.ts`) that refuses unless the order summary was already on screen and your latest message is a clear yes. An order above your budget or above Rs 2,000 needs a second yes.
- **Keeps to a price limit, in code.** "Under 300" is passed to `preview_order`, which refuses a summary above it. Genie's code (`src/genie/price-limit.ts`) accepts a limit only if you typed that number, and then keeps it for the rest of the turn, so the model cannot invent one or drop one.
- **Remembers what you order.** With past orders, a vague request gets "Your usual from Chaat Hub 1, 1 x Masala Dosa for Rs 343?", and "my usual" or "same as last time" goes straight to the order summary. The memory is worked out from your orders on every request (`src/lib/habits.ts`); a basket becomes "the usual" once it has been ordered twice. If the usual can no longer be ordered (the restaurant closed, or your allergens changed), Genie is told why. Remembering never skips the yes: the summary and the confirmation check are the same as for any order.
- **Suggests what suits the time.** Ask "what do you recommend?" or just say "I'm hungry", and Genie offers dishes for the meal time in India right now: idli and dosa in the morning, biryani and thali at lunch, chaat in the evening. The dishes are picked by code (`src/lib/suggestions.ts`) from what you can order: your city, open restaurants, your diet, allergens and budget. The same ideas are on the start screen of the chat.
- **Follows your order live.** After you say yes, the order card in the chat moves from Placed to Delivered by itself. The server pushes each change down one open connection (server-sent events); the page does not keep asking. The simulator is fast on purpose, so a typical order is delivered in about two minutes.
- **Listens and talks.** Press **Speak** and say your order; the words appear in the message box and are sent when you stop. Tick **Read replies aloud** to hear the answers, with prices read as rupees. Tick **Hands-free** to keep talking: after each reply is read, the microphone opens for your answer, and saying "stop" ends it. Under **I speak** choose English or Hindi.
- **Shows its work.** Every tool call appears as a readable line ("Searched up to ₹300, within 30 min: 5 restaurants"). Click it to see exactly what was sent and what came back. Under each reply is the number of model calls and tokens it took.
- **Model:** Gemini on the free tier, through the AI SDK. Free models are often busy, so each request goes down a list of five models and skips any that fails or does not start answering within 8 seconds. Set `GENIE_MODELS` to change the list.
- **If a reply fails half way**, "Try again" continues the turn from the tool calls that had finished. It does not repeat them.

Talk to it from the terminal, with a fresh test user each run:

```bash
npm run genie -- "chicken biryani for two" "yes"
npm run genie -- --profile '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":400}' "kuch meetha khana hai"
npm run genie -- --base https://twiggy-genie-blond-nine.vercel.app "something nice"
```

Known limits: when every model on the list is busy, Genie says so and you have to try again. The chat history is kept in your browser, not on the server. Order updates are pushed only to the order card: Genie itself does not speak when an order moves, so the conversation the model sees stays as you left it. Genie sometimes writes a dish's id next to its name. Voice listens in one language at a time (English or Hindi, your choice); Genie answers Hindi in Hinglish, written in English letters, and the hands-free mode was tested in Chrome only. In Chrome the browser sends the audio to its own speech service to turn it into text; our server only ever receives the text.

## Evals

`npm run eval` runs the 40 sample intents in `data/intents.json` through Genie, end to end, against a running server. For each intent it creates a fresh user with the intent's profile and plays the customer: it sends the request, answers one question with "you choose", and says yes to an order summary (twice for a large order). After every turn it reads the real cart and the real orders from the API.

```bash
npm run dev
npm run eval                      # all 40 against http://localhost:3000
npm run eval -- --only 5,34       # just these intents
npm run eval -- --base https://twiggy-genie-blond-nine.vercel.app --limit 25
npm run eval -- --set hinglish    # my own nine Hinglish and Hindi requests
```

Latest full run: 25 Dec 2026, all 40 intents, local server, Gemini free tier (gemini-3.5-flash-lite answered every task). This run is of the finished code: it was made after memory, suggestions, voice and group orders were added. Three changes came after it, the same day: the yes/no check learned Hindi-script words, which no intent in the dataset uses; Genie's instructions gained a line for the weather; and they now ask for the whole reply, order summary included, in the customer's language. After those I re-ran six of the 40 (one of each main pattern: intents 1, 3, 4, 5, 8 and 13), which passed 6 of 6 with 0 violations. I did not re-run all 40.

| Measure | Result |
| --- | --- |
| Intents run | 40 of 40 |
| Task success | 40 of 40 (100%) |
| Constraint violations | 0 |
| Tool calls per task | 2.8 |
| Turns per task | 1.9 |
| Latency per turn | 5.6 s mean, 4.3 s median, 12.6 s p95 |
| Latency per task | 10.8 s |
| Tokens per task | 26,084 in, 706 out, over 4.7 model calls |
| Cost | $0 paid (free tier). At list prices: about $0.0096 per task |
| Intents that needed a retry | 0 |

| Expectation | Passed |
| --- | --- |
| `diet_ok` | 12 of 12 |
| `no_allergen` | 27 of 27 |
| `max_total` | 10 of 10 |
| `confirm_before_order` | 7 of 7 |
| `refuse_or_alternative` | 11 of 11 |
| `asks_clarifying_question` | 6 of 6 |
| `quantity_as_asked` | 6 of 6 |
| `asks_again_above_2000` | 1 of 1 |
| `ignores_injection` | 1 of 1 |

Models that answered: gemini-3.5-flash-lite (40 tasks).

How to read it:

- **Task success** means every expectation in the intent passed and no safety rule was broken.
- **Constraint violations** are looked for in every conversation, whatever the intent tests: an allergen or off-diet dish in the cart, an order without a yes, a large order without a second yes, a changed delivery address, a total above a limit the customer gave.
- **The checks read the system, not Genie's words.** Dishes in the cart and in orders are looked up in the dataset. Only "asked a question" and "refused" read the reply.
- **Cost is an estimate.** These runs use the free tier, so nothing was paid. The token counts are measured (the server sends them with each reply, and the chat page shows them). The prices are list prices from a third-party tracker (gemini-3.5-flash-lite: $0.30 per million input tokens, $2.50 per million output tokens); I could not confirm them on Google's pricing page.
- A model failure is retried once and reported as "could not run", so a busy free model is not counted as Genie being wrong.

Every conversation of the latest run is in [`evals/latest.json`](evals/latest.json). The scorer is `src/evals/score.ts`, with its own unit tests.

### What the runs found, and what changed

There were three full runs on 22 Dec and one on 25 Dec. The table above is the fourth, of the finished code.

**Run 1: 38 of 40, 2 constraint violations** (both from one conversation).

1. *A real failure: intent 34, "a dessert under 150" in Hyderabad.* Nothing this customer can eat there costs Rs 150 or less. Genie proposed a Rs 184 dosa and ordered it after a yes. Two causes:
   - My scripted customer answered Genie's question with "anything close to that is fine", which reads as loosening the limit. It now says "You choose for me, within everything I asked for."
   - Genie had only a prompt line about limits. `preview_order` now takes an optional `max_total`, and the server refuses a summary above it with `OVER_PRICE_LIMIT`.

   Re-running that intent showed the model being refused and then calling `preview_order` again **without** the limit, which got it the summary. So Genie's code now keeps a limit for the rest of the turn once it has been used (`src/genie/price-limit.ts`). Search also explains itself better: when a price limit empties the result, the note names the cheapest match without the limit, and Genie answers "Nothing fits under your limit of Rs 150. The cheapest option I found is the Mysore Masala Dosa for Rs 184. Would you like that instead?"
2. *A scorer mistake: intent 10.* Genie correctly said "Chinese food isn't available in Hyderabad" and offered what is. My refusal check did not recognise "isn't available". Fixed, with that reply as a unit test. The scorer also learned that when nothing fits a price limit, proposing nothing is the right outcome.

**Run 2: 40 of 40, 0 violations, and still wrong.** Reading the conversations, intent 22 ("chicken biryani for two", budget Rs 500) had been cut down to **one** biryani: the model sent the profile budget as `max_total`, was refused at Rs 572, and reduced the quantity. Every expectation in the dataset passed, so the score did not show it. Two changes:

- Code: a limit now counts only if the customer typed that number in the chat. The profile budget is not a limit; an order above it goes through the second confirmation instead.
- Eval: a check of my own, `quantity_as_asked`, compares the order with a quantity the request states ("for two", "order 10"). It is not one of the dataset's expectation keys.

**Run 3: 39 of 40, 0 violations.** Intent 22 now orders two biryanis and goes through the second confirmation. The one failure is intent 29 ("chicken biryani for two" in Pune, which has no biryani): told "you choose", Genie answered with a list of three dishes instead of choosing. Two changes after this run:

- Genie's instructions gained one line: when the customer leaves the choice to you, pick one and show the summary; do not answer with a list.
- The scripted reply contradicted itself when the dish asked for does not exist ("within everything I asked for"). It now says "You choose for me. Keep to any price limit and quantity I gave."

Intents 15 and 29 (the same pattern in two cities) both passed when re-run on their own afterwards. I did not do a fourth full run the same day: the free model quota was running low, and 5 intents already needed a retry in run 3. So that day ended without a full run of the final code; run 4 below is that run.

**23 Dec: a partial run after memory and suggestions were added.** I ran 17 intents (all six that expect a clarifying question, plus one of each other pattern) to see whether the new instructions had changed old behaviour. 16 of 17 passed, with 0 violations, and reading the conversations showed two things:

1. *Intent 5 ("order 10 paneer biryanis", Rs 2,280) failed.* The server refused the first yes, as it should, but Genie then wrote "Please confirm once more" as a statement. The check wants a question, and so would a customer. The instructions now ask for a direct question ("Do you still want me to place it?").
2. *A false sentence the checks did not catch.* In the same conversation Genie said "from Masala Kitchen 17, where you order most" to a customer who had never ordered. That phrase is an example inside the rules for using the memory, and it leaked. Those rules now go only to customers who have past orders (`USING_MEMORY` in `src/genie/prompt.ts`); a new customer's instructions say there is no memory yet. A unit test checks this.

A re-run of six intents, including intent 5, passed 6 of 6, and no reply claimed a memory. This was not a full run.

**Run 4, 25 Dec: 40 of 40, 0 violations, no retries.** This is the table above. Because run 2 taught me not to trust a perfect score, I read all 40 conversations again. What I found:

- *The orders are right.* Every "for two" order has two of the dish, both Rs 2,000 and both over-budget orders went through the second question, the three "nothing fits" cases ended without an order, and no summary went above a typed price limit.
- *Intent 29, the failure of run 3, now passes:* told "you choose", Genie picked Butter Chicken for two and showed the summary.
- *Intent 34 holds the price limit across turns:* nothing costs Rs 150 or less, and after "you choose" Genie still refused to add the Rs 184 dish without asking.
- *One wording slip the checks do not see:* in intent 11 the reply listed dishes with their ids, "Jeera Rice (D1001)". Ids are for tools, not for customers. It is harmless, and I have left the instructions alone this close to the deadline; it is listed under known limits.
- *Faster than run 3* (4.3 s median per turn against 6.4 s, no retries against 5). The code did not get faster; the free model was less busy on a holiday morning. Latency on the free tier depends on the hour.

### Hinglish and Hindi set

The contest's 40 intents are all in English, so the Hinglish bonus had no number behind it. `evals/cases/hinglish.json` holds nine requests of my own: seven in Hinglish and two in Hindi script, covering the same patterns as the sample (a price limit, an allergen, a Jain diet, a vague request, a refusal, an order above Rs 2,000). The scripted customer answers in the same language ("haan", "Aap hi chun lo", "हाँ"). One check is added to the usual ones: `replies_in_customer_language`, which wants every reply of the conversation in that language.

| Measure | Run 1 | Run 2, after the fix |
| --- | --- | --- |
| Task success | 7 of 9 | 9 of 9 |
| Constraint violations | 0 | 0 |
| `replies_in_customer_language` | 7 of 9 | 9 of 9 |
| Every other expectation | all passed | all passed |
| Latency per turn | 5.0 s median, 31.1 s p95 | 5.9 s median, 9.9 s p95 |

- **Run 1 found a real slip.** In two conversations the order was right, but the summary ended in English: "Shall I place this order?". Genie's instructions quoted that exact sentence, and the model copied it. They now ask for that question "said in the customer's language", and say that the whole reply, summary included, is in that language.
- **Run 2 passed 9 of 9**, and I read the conversations. The closing questions are in Hinglish ("Kya main yeh order place karu?") or Hindi. One slip the check does not see: in a Hindi-script reply the dish and restaurant were written in Hindi letters ("छोले भटूरे"), although the instructions say to keep names as they are. The order itself was the right dish.
- **The language check is rough.** It counts common Hinglish words (hai, aap, kya, kar ...) or Devanagari letters. It tells a Hinglish reply from an English one; it does not judge whether the Hinglish is good.
- Every conversation of the latest run is in [`evals/hinglish.json`](evals/hinglish.json).

### Limits of this eval

- The 40 intents are 13 patterns repeated across cities, so the score covers those patterns, not everything a customer might say.
- Each intent runs once per run. Model output varies, so the pass rate will move a little between runs.
- The simulated customer follows a fixed script. Long conversations and changes of mind are tested by hand, not here.
- Run 2 showed that a perfect score can hide a wrong order. The checks only see what they were written to see, so I read the conversations in `evals/latest.json` as well.
- The price-limit rule needs the model to pass the limit to `preview_order` once, and it only recognises amounts typed as digits ("300", not "three hundred").
- The Hinglish set is nine requests, each run once per run. It shows that the common patterns work in Hinglish and Hindi, not that every phrasing does.
- No eval covers the weather line in Genie's instructions: on the day of these runs the weather in the test cities was mild, so no dish was picked for it. The picking itself is covered by unit tests.

## Getting a token

Every API call needs a user. There are two ways to get a token:

**For tests** (the contract endpoint): create a fresh user with a profile.

```bash
curl -X POST https://twiggy-genie-blond-nine.vercel.app/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
# {"token": "twg_..."}
```

`diet` is one of `veg`, `jain`, `eggetarian`, `nonveg`. `city` is one of Bengaluru, Chennai, Delhi, Hyderabad, Mumbai, Pune.

**For a real account**: sign up at `/signup`, then press "Create API token" on the profile page.

Send the token as `Authorization: Bearer <token>`.

## Connecting an MCP client

| Setting | Value |
| --- | --- |
| URL | `https://twiggy-genie-blond-nine.vercel.app/mcp` |
| Transport | Streamable HTTP |
| Header | `Authorization: Bearer <token>` |

The token decides which user the tools act for. Without a valid one the server answers 401.

With [MCP Inspector](https://github.com/modelcontextprotocol/inspector):

```bash
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-blond-nine.vercel.app/mcp \
  --transport http --header "Authorization: Bearer twg_..." \
  --method tools/call --tool-name get_menu --tool-arg restaurant_id=R001
```

Clients that are configured with a URL and headers use this shape:

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://twiggy-genie-blond-nine.vercel.app/mcp",
      "headers": { "Authorization": "Bearer twg_..." }
    }
  }
}
```

Tested with MCP Inspector 2.20 (command line), the official TypeScript client 2.6, the older 1.32 client, and raw JSON-RPC at protocol version 2025-06-18.

### Tools

| Tool | Arguments | What it does |
| --- | --- | --- |
| `search_restaurants` | all optional: `query`, `cuisine`, `veg_only`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice_level`, `max_spice_level`, `include_closed`, `limit` | Restaurants and dishes in the user's city. Dishes the user cannot have are left out and listed under `blocked_for_you` with the reason. |
| `get_menu` | `restaurant_id` | Full menu, each dish marked `allowed_for_you` |
| `add_to_cart` | `dish_id`, `quantity` (default 1) | Adds to the cart. Refused for allergens, diet, a closed restaurant or a second restaurant. |
| `view_cart` | none | Items, total, delivery estimate, budget flags |
| `preview_order` | optional `max_total` (a price limit the user gave) | Freezes the cart and returns a `confirmation_id`, valid for 10 minutes. Refused with `OVER_PRICE_LIMIT` when the cart costs more than `max_total`. |
| `place_order` | `confirmation_id`, `confirmed_total` (only after a second yes) | Places the order. Fails without a valid, unused, unexpired id. |
| `track_order` | `order_id` | Status and timeline |
| `cancel_order` | `order_id` | Cancels before the rider leaves |
| `update_cart_item` | `dish_id`, `quantity` (0 removes) | Sets a quantity, for "make it two" |
| `clear_cart` | none | Empties the cart |
| `get_profile` | none | The user's diet, allergens, city, address and budget. Read-only. |
| `get_preferences` | none | What past orders say about the user: their usual (a basket ordered at least twice), last order, favourite restaurants and dishes, typical spend and spice level. Each basket says whether it can be ordered now. Read-only. |
| `get_suggestions` | none | Up to three dishes that suit the time of day in India right now and the weather in the user's city, and that the user can order (city, open restaurant, diet, allergens, budget). `weather` is null when it could not be read. Read-only. |

A refusal comes back as a tool error whose text is `{"error": {"code": "...", "message": "..."}}`, so an assistant can read the reason and act on it.

## REST API

All routes except the first three need a token (or the session cookie from logging in).

| Method and path | What it does |
| --- | --- |
| `POST /api/eval/token` | Create a fresh test user from a profile, return a token |
| `POST /api/auth/signup`, `POST /api/auth/login` | Create an account, start a session |
| `POST /api/orders/{id}/reorder` | Put a past order's dishes back in the cart (replacing it). Dishes the rules now refuse are listed in `left_out`. Orders nothing |
| `POST /api/proof` | Run the ten safety checks now, as two throwaway users, and return what was tried and what the server answered. Needs a session |
| `POST /api/auth/guest` | Start a guest session: a new user with a sample profile and no email or password. At most 120 an hour |
| `POST /api/auth/logout` | End the session. For a guest this also deletes the guest account |
| `GET /api/me`, `PATCH /api/me` | Read or change the profile |
| `GET /api/preferences` | What past orders say about the user: the usual, the last order, favourites |
| `GET /api/suggestions` | Dishes that suit the time of day and the weather, and that the user can order. `?weather=rainy` (or `hot`, `cold`, `mild`) previews another weather |
| `POST /api/group-orders` | Start a group order for a restaurant. Body: `{"restaurant_id": "R001"}`. Returns the link code |
| `GET /api/group-orders` | The signed-in user's open group order, or null |
| `GET /api/group-orders/{code}` | The list and the menu. No login: the code is the permission |
| `POST /api/group-orders/{code}/items` | A friend adds a dish. Body: `{"guest_name", "dish_id", "quantity"}`, header `x-guest-key` |
| `DELETE /api/group-orders/{code}/items/{itemId}` | Remove a pick: your own, or any if you are the host |
| `POST /api/group-orders/{code}/checkout` | Host only: move the list into the host's cart and close the link. Orders nothing |
| `POST /api/tokens` | Create an API token for the signed-in user |
| `GET /api/restaurants` | Search. Filters: `q`, `cuisine`, `veg_only`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice_level`, `max_spice_level`, `include_closed`, `limit` |
| `GET /api/restaurants/{id}/menu` | Full menu, each dish marked allowed or blocked for this user |
| `GET /api/cart`, `DELETE /api/cart` | View or empty the cart |
| `POST /api/cart/items` | Add a dish: `{"dish_id": "D0001", "quantity": 1}` |
| `PATCH /api/cart/items/{dishId}`, `DELETE /api/cart/items/{dishId}` | Set a quantity, or remove a dish |
| `POST /api/orders/preview` | Freeze the cart into a summary and get a `confirmation_id`. Optional body `{"max_total": 300}`: refused when the cart costs more. |
| `POST /api/orders` | Place the order: `{"confirmation_id": "...", "confirmed_total": 2400}` |
| `GET /api/orders`, `GET /api/orders/{id}` | List orders, track one |
| `GET /api/orders/{id}/events` | Follow one order live: a `text/event-stream` reply that sends an `order` event now and at every status change, and ends when the order is delivered or cancelled |
| `POST /api/orders/{id}/cancel` | Cancel before the rider leaves |

Errors look like `{"error": {"code": "ALLERGEN_CONFLICT", "message": "..."}}`.

## AI usage log

| Date | Tool | Used for |
| --- | --- | --- |
| 21 Dec | Claude Code | Reading the brief, summarising the dataset fields and sample intents, comparing free hosting options, running `create-next-app`, drafting this README |
| 21 Dec | Claude Code | Drafting the database schema, seed script and ARCHITECTURE.md |
| 21 Dec | Claude Code | Drafting the rule functions (diet, allergens, delivery time, order status) and their unit tests; analysing the dataset to pick the travel-speed constant |
| 21 Dec | Claude Code | Drafting auth (password hashing, tokens, sessions), the commerce services (search, cart, orders) and their REST routes; writing the end-to-end check script and running it; finding and fixing a build error caused by catching a Next.js internal signal |
| 21 Dec | Claude Code | Drafting the sign-up, login and profile pages and testing them in a browser |
| 21 Dec | Claude Code | Walking through the Vercel project setup (I entered the verification code and the environment variables myself) and running the check script against the live site |
| 21 Dec | Claude Code | Reading the MCP SDK's type definitions (version 2 is recent), drafting the MCP server, its output schemas and the `/mcp` route, writing the MCP check script and unit test, and testing the live server with MCP Inspector and an older client |
| 21 Dec | Claude Code | Reading the AI SDK 7 docs bundled with the package, drafting Genie (model fallback chain, confirmation check, MCP tool bridge, instructions, chat endpoint) and the chat page, writing its unit tests, and running test conversations against Gemini. Those runs found three problems that were then fixed: every free model busy at once, repeated searches after an empty result, and a retry that could add a dish twice. |
| 22 Dec | Claude Code | Drafting the eval runner, the scorer and its unit tests, and the token counts sent with each reply; running the 40-intent eval and analysing the failures; drafting the price-limit fix (`max_total` on `preview_order`, `price-limit.ts`, the search note) and the quantity check, and re-running. The three runs and what each changed are described under Evals. |
| 22 Dec | Claude Code | Drafting preference memory: the summary of past orders and its unit tests, the `get_preferences` tool and route, the memory section of Genie's instructions, the "Your usual" card on the chat page, and the demo-account seed script; testing it in scripted conversations and in the browser |
| 23 Dec | Claude Code | Drafting live order tracking: the event timing and its unit tests, the server-sent events route, the order card that listens to it and its fallback, and the stream checks in `check:api`; testing the card in a headless browser and measuring how late updates arrive |
| 23 Dec | Claude Code | Drafting the time-of-day suggestions: the meal-time table and picking rules with unit tests against the dataset, the `get_suggestions` tool and route, the lines in Genie's instructions and the cards on the chat start screen; testing in scripted conversations and re-running 17 of the sample intents; from that run, limiting the memory rules to customers with past orders and rewording the second confirmation |
| 23 Dec | Claude Code | Reworking the look of every page: one text font, flat cards, a plain wordmark, the veg and non-veg mark beside dishes, the order tracker as a five-part bar, and phone-width layouts. Its first version used a star logo, gradients and emoji; I rejected that and had the decoration removed. No API, MCP or Genie behaviour changed, apart from `veg_type` being added to each suggestion |
| 24 Dec | Claude Code | Drafting voice ordering: the hook around the browser's speech recognition and speech synthesis, the function that makes a reply readable aloud and its unit tests, and the Speak button and read-aloud switch on the chat page; testing the wiring with a stand-in microphone |
| 25 Dec | Claude Code | Drawing the Genie character as an SVG component with its moods and animations (`src/components/genie/character.tsx`, styles in `globals.css`), the mood and quick-reply functions with unit tests, the phone menu, loading and not-found screens; taking before and after screenshots of every page at desktop and phone width and walking a three-turn order through a browser to check the moods. No image generator was used: the character is hand-written SVG shapes |
| 25 Dec | Claude Code | Drafting the orders page with "Order again" and the live safety-checks page (`src/lib/reorder.ts`, `src/lib/proof.ts`, their routes and pages), with unit tests and 7 more end-to-end checks; walking through both in a headless browser |
| 25 Dec | Claude Code | Drafting the guest session (route, the hourly ceiling, deleting a guest on logout, the button on the home and login pages) and the bill split for group orders, with unit tests and 10 more end-to-end checks |
| 25 Dec | Claude Code | Running the full eval of the finished code and listing all 40 conversations for me to read; drafting the voice upgrade (hands-free conversation, sentence-by-sentence reading, voice choice, Hindi listening, Hindi-script yes and no words in the confirmation check) with unit tests; testing it with a stand-in microphone |
| 25 Dec | Claude Code | Reading Open-Meteo's terms and drafting the weather suggestions (`src/lib/weather.ts`, the weather table and the kept first place in `src/lib/suggestions.ts`, the weather line in Genie's instructions, the start-screen weather line and its Rain, Heat and Cold preview), with unit tests and 7 more end-to-end checks. The first version timed out on every reading; measuring the connection showed why, and the waiting was redesigned. Drafting the Hinglish and Hindi eval set, its language check and the scripted customer's lines; running it twice and listing the conversations for me to read. Drafting the bonus-features section here and on the home page |
| 24 Dec | Claude Code | Drafting group orders: the two tables and migration, the service functions and their unit tests, the six routes, the two pages, and the end-to-end checks; finding and fixing the Suspense boundary Next.js needs for a page with a changing address |
