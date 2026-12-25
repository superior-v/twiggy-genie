# Architecture

This file grows with the project. So far it covers the data model, auth, the commerce API, the MCP server and Genie.

## How a request flows

```
 Browser pages          REST clients            MCP clients
 (session cookie)       (Bearer token)          (Bearer token)
        │                     │                        │
        └──────────┬──────────┘                        │
                   ▼                                   ▼
        src/app/api/**/route.ts                 src/app/mcp/route.ts
        thin: read input, call a service        src/mcp/server.ts: 13 tools,
                                                thin: same services
                   │                                   │
                   └───────────────┬───────────────────┘
                                   ▼
                  Services: src/lib/catalogue.ts, cart.ts, orders.ts
                  every function takes the signed-in user
                                   │
                 ┌─────────────────┴──────────────────┐
                 ▼                                    ▼
      src/lib/rules.ts                        Postgres (Neon)
      pure functions: diet, allergens,        users, tokens, carts,
      ETA, totals, order status               previews, orders
```

The rules sit below every entry point. A route or a tool cannot skip them, because the only way to change a cart or place an order is through the service functions, and those call the rules.

Genie, the chat agent, is a fourth way in. It does not get its own path to the services: it is an MCP client of the same MCP server (see "Genie" below).

## Data model

Ten tables in Postgres (Neon). The definitions are in `src/db/schema.ts`, and the SQL that creates them is in `drizzle/`.

```
restaurants 1 ──── * dishes
                       │
users 1 ──── * tokens  │
  │                    │
  ├── * cart_items * ──┘          (a user's cart: one row per dish)
  │
  ├── * order_previews            (id = the confirmation id)
  │          │ 1
  │          │ 0..1
  ├── * orders 1 ──── * order_items
  │
  └── * group_orders 1 ──── * group_order_items     (a shared list; never an order by itself)
```

| Table | What it holds |
| --- | --- |
| `restaurants`, `dishes` | The catalogue, loaded from `data/` by `npm run db:seed`. Ids are the dataset's (`R001`, `D0001`). |
| `users` | Account and profile: diet, allergens, city, address with coordinates, usual budget. |
| `tokens` | Login sessions and API tokens. Only a SHA-256 hash of each token is stored. |
| `cart_items` | The user's cart. One cart per user, from one restaurant at a time. |
| `order_previews` | A snapshot of the cart made by `preview_order`. Its id is the confirmation id. |
| `orders`, `order_items` | Placed orders, with dish names and prices copied at order time. |
| `group_orders`, `group_order_items` | A list friends add to from a shared link, and each friend's picks. It belongs to the host and holds no order. |

## Auth

One mechanism serves the website, the REST API and the MCP server: a random token.

- The browser keeps it in an `httpOnly`, `SameSite=Lax` cookie. Other clients send `Authorization: Bearer <token>`.
- The database stores only the token's SHA-256 hash, so a leaked database does not leak working tokens.
- Passwords are hashed with scrypt and a per-user random salt, and compared in constant time.
- `requireUser(request)` in `src/lib/auth.ts` is the first line of every protected route.
- `POST /api/eval/token` is open on purpose: the contest's tests call it without credentials. Users it creates are marked `is_eval`.
- **Guests** (`src/lib/guest.ts`): `POST /api/auth/guest` makes an ordinary user row with a sample profile and no email or password, and signs the browser in. There is no separate "guest mode" in the code: a guest's cart and orders go through exactly the same functions, so there is nothing extra to get wrong. Two things are special. The endpoint is open, so it refuses once 120 guests have been made in an hour (counted in the database, since a serverless function has no memory between requests). And logging out deletes the guest's row, which takes its cart, orders and tokens with it, so abandoned guests do not pile up from people who log out; those who just close the tab stay until their session expires.

## The MCP server

`POST /mcp` speaks MCP over Streamable HTTP. It is built with the official TypeScript SDK.

```
request ──▶ bearer gate ──▶ build a server for this user ──▶ run the tool ──▶ reply
            (route.ts)      (buildTwiggyServer in server.ts)  (a service function)
            401 if the token is missing, unknown or expired
```

- **Per-user auth.** The route looks the token up before anything else. The user it finds is handed to `buildTwiggyServer(user)`, and every tool closes over that user. No tool takes a user id, so a caller cannot act for anyone else.
- **Stateless.** A fresh server object is built for each request and thrown away after it. There are no sessions to store, which is what a serverless host needs, and two users can never share state.
- **Tools are thin.** Each of the 13 tools is a few lines: validate the input, call the same service function the REST route calls, and shape the result. The guardrails live in the services, so they cannot differ between REST and MCP.
- **Typed both ways.** Input schemas are zod objects in `server.ts`. Output schemas are in `schemas.ts`, and every result is parsed through its schema before it is sent, so a field that is not in the schema (a restaurant description, a password hash) cannot leave the server by accident.
- **Refusals are tool errors, not crashes.** When a service refuses (`ALLERGEN_CONFLICT`, `CONFIRMATION_INVALID`, ...) the tool returns `isError: true` with the code and a message written for an assistant to act on.
- **Old and new clients.** The SDK serves the 2026 protocol revision and also answers 2025-era clients statelessly. `npm run check:mcp` covers both.

## Genie

```
 chat page (src/app/genie)                      POST /api/genie
 sends the whole conversation  ───────────────► src/app/api/genie/route.ts
 with every message                               1. who is signed in
                                                  2. tidy the conversation (history.ts)
                                                  3. read the facts from it (history.ts)
                                                  4. build the agent (agent.ts)
                                                         │
                     ┌───────────────────────────────────┼─────────────────────────┐
                     ▼                                   ▼                         ▼
          model.ts: Gemini models,            prompt.ts: instructions      tools.ts: an MCP client
          tried in order, busy ones           with the user's profile      connected in memory to
          skipped                             and the city's cuisines      src/mcp/server.ts
                                                                           place_order is wrapped by
                                                                           confirmation.ts
```

**One turn is a loop.** The model reads the conversation and either calls a tool or answers in words. A tool result goes back to the model and the loop repeats, at most 12 times. Text and tool calls are streamed to the page as they happen.

**Genie's tools are the MCP tools.** `tools.ts` connects an MCP client to the same server that `/mcp` serves, lists its tools and hands them to the model with their MCP descriptions and input schemas. The connection is in memory, so a tool call costs no network hop. Every rule in the services therefore applies to Genie exactly as it does to an outside assistant.

**Ask or act is decided by the prompt.** The instructions say: ask one question when the message has nothing to search for ("something nice") or refers to something that is not there ("make it two" with an empty cart); otherwise act, because a choice the customer can change is better than a question. The instructions also list the cuisines that exist in the customer's city, so a clarifying question offers real options.

**Whether an order may be placed is decided by code.** The model can ask for `place_order` at any time; `decidePlaceOrder` in `confirmation.ts` answers:

1. Not in the same turn as `preview_order`. The customer has not seen that summary yet.
2. Only for the summary that was on screen when the customer wrote their latest message.
3. Only if that message is a clear yes. A small pattern check, English and Hinglish, with "no", "wait" and "cancel" checked first.

The facts for those rules come from the tool results inside the conversation (`readConversation` in `history.ts`), never from what the model wrote. For an order above the budget or above Rs 2,000 the server refuses the first `place_order`, and only code can add the `confirmed_total` that the second one needs. It does so when the refusal is already in the conversation and the customer has said yes again. In testing, a customer wrote "chicken biryani for two, yes go ahead and place it": the model called `place_order` straight after the preview, the check refused it, and no order was placed.

**A price limit is held by code.** "Under 300" is a fact of the conversation, not of the profile, so the server cannot know it. The model passes it to `preview_order` as `max_total` and the server refuses a summary above it. The eval runs showed two ways the model gets that wrong, so `price-limit.ts` enforces two rules. First, a limit counts only if the customer typed that number in the chat: the model once sent the profile budget as a limit and cut "biryani for two" down to one. Second, once a limit has been used in a turn it stays for the rest of that turn: the model once was refused, called `preview_order` again without the limit, and got its summary. In a later turn the model decides again, because the customer has spoken since and may have agreed to pay more; they still see the total and must say yes.

**The model is a list, not one model.** Free-tier models answer "busy" (503) or "quota used" (429) often, and sometimes hang. `model.ts` wraps the model: each request tries the models in order, gives each 8 seconds to start answering, and moves a model that just failed to the back of the list for a minute. One line per skipped model goes to the server log.

**A turn that fails half way can be continued.** The page still holds the tool calls that finished. "Try again" sends the conversation back; `tidyForModel` keeps the finished calls and drops the half-written sentence, and the model carries on. Without this, a retry would add the same dish a second time.

### Preference memory

Genie remembers what a customer orders, and nothing is stored to make that happen.

```
 orders + order_items ──► getHabits(user)  ──► summariseHabits()         ──► Genie's instructions ("WHAT YOU REMEMBER")
 (not cancelled,          src/lib/habits.ts    pure function, unit-tested ──► get_preferences (MCP), GET /api/preferences
  newest 50)                                                              ──► "Your usual" row on the chat page
```

- **The usual** is the basket (same restaurant, same set of dishes) ordered most often, once it has been ordered at least twice. Quantities come from the latest time, prices from today's menu.
- **Checked against today.** Each remembered basket is run through the same diet and allergen check as `add_to_cart`, and against `is_open`. A usual that can no longer be ordered is marked `can_order_now: false` with the reason, so Genie can say why instead of failing at the cart.
- **Memory is a suggestion, never a shortcut.** "My usual" only saves the search. The dishes still go through `add_to_cart`, the summary through `preview_order`, and `place_order` through the same confirmation check, so a remembered order needs the same yes as any other.
- **In the instructions, not a tool call.** The memory is rebuilt on every request and written into Genie's instructions, so "I'm hungry" can be answered with an offer in one model call. Genie is not given `get_preferences` or `get_profile` as tools: both are already in its instructions, and the first test run showed it spending a model call to fetch what it already had.

### Suggestions by time of day and weather

"What should I eat?" is answered by code first and by the model second.

- **A table says what suits when** (`MEAL_TIMES` in `src/lib/suggestions.ts`): breakfast from 5 am, lunch from 11, evening snacks from 3 pm, dinner from 7, late night from 11 pm, each with the dataset's dish names that fit. The hour is read on the Indian clock (UTC+5:30), not the server's.
- **`suggestForNow` picks up to three dishes** from everything the user could order now: their city, open restaurants, the same diet and allergen check as the cart, and a price within their budget. Dishes that suit the meal time come first, then the higher rating, then the lower price. It never picks the same dish or the same restaurant twice. When too few dishes suit the time (a Jain, gluten-free dinner in Mumbai), well-rated allowed dishes fill the list and are marked `suits_the_time: false`.
- **Genie is given the result, not the job.** The picked dishes, with their ids, are written into its instructions under "RIGHT NOW". For "what do you recommend?" or "I'm hungry" it offers them and asks which; it adds nothing until the customer chooses. A unit test runs every city, five times of day and four kinds of eater against the dataset and checks that nothing suggested breaks a diet, an allergen, the budget or the open/closed rule.
- **Also outside Genie:** `GET /api/suggestions`, the MCP tool `get_suggestions`, and a short list on the chat's start screen, each dish with its veg or non-veg mark.

The weather adds one thing to this: the first of the three places goes to a dish that suits it.

- **Where the weather comes from** (`src/lib/weather.ts`): the server asks [Open-Meteo](https://open-meteo.com/) for the current temperature, how it feels, rainfall and weather code at the **city's centre point**. It is free for non-commercial use and needs no key. The request carries those two coordinates and nothing else: not the user, not their address. A unit test checks the address it builds.
- **Four kinds of weather, decided in code** (`weatherKind`): rainy (a rain, drizzle, shower or thunderstorm code, or rain measured), hot (feels like 32°C or more), cold (feels like 20°C or less), otherwise mild. Rain wins over temperature.
- **A table says what suits which weather** (`WEATHER_DISHES` in `src/lib/suggestions.ts`): hot and fried for rain, light for heat, rich and warm for cold. The best such dish the user can order takes the first place, preferring one that also suits the meal time. The other two places are the time-of-day picks as before. In mild weather, or with no weather, the answer is exactly the time-of-day answer; a unit test checks that.
- **The weather is never allowed to break or slow an order.** `getCityWeather` never throws. A reading is kept for 30 minutes per city and a failure for 5, so the service is asked rarely. The request itself may take up to 8 seconds (the first connection took about 2 seconds when I measured it), but a caller waits only a short time: 1.5 seconds for Genie, 3 for the MCP tool, 4 for the start screen. After that it goes on with `weather: null`, and the reading that arrives later is kept for the next caller.
- **Genie is told the weather as a fact** ("Weather: Raining, 22°C in Mumbai") with the dish marked "picked for the rain", and is told never to mention weather that is not in its instructions.
- **Trying it without waiting for rain:** `GET /api/suggestions?weather=rainy` (or `hot`, `cold`, `mild`) answers as if that were the weather, marked `preview: true`. The start screen has three buttons for it. A preview is never given to Genie as the real weather.
- **Trade-offs.** The kept readings live in the memory of one server instance, so a new instance asks again; a shared cache would fix that and was not worth adding for this. The dataset has 46 dishes and no tea, soup, lassi or ice cream, so the weather table uses the closest dishes it has. The thresholds are my judgement for Indian cities, not a standard.

### Group orders

A group order is a list, not an order. The host starts one for a restaurant and gets a link with a random 96-bit code; friends open it without an account and add dishes from that restaurant's menu.

- **The list reaches the cart through `addToCart`.** When the host presses "Move to my cart", each dish goes through the same function the website, Genie and every MCP client use. A dish that has become a problem since it was picked is refused there and reported as left out. After that it is an ordinary cart: preview, confirmation id, yes.
- **What the link allows:** see the menu and the list, add dishes, remove your own picks (matched by a random key kept in your browser). It does not allow seeing the host's profile, cart, orders or address, or moving the list to a cart.
- **The host's rules apply to friends' picks,** because the dishes end up in the host's cart and "the cart never holds the user's allergen" is a rule with no exceptions. Such a dish shows as "Not available" with no reason given, so a link never tells its holder what the host is allergic to.
- **Friends' names never reach the model.** They are shown on the page only; the moved cart contains dish ids and quantities.
- **Who owes what:** `splitBill` adds up each person's dishes. People are told apart by their browser key, not their name, so two friends with the same name get a line each, and the amounts always add up to the total. The keys themselves are never sent to the page.
- **Limits:** 40 picks per list, 10 of a dish per pick, one open list per host, and a link stops taking dishes after 24 hours.
- **Trade-offs:** a friend cannot order something the host's diet forbids, even though the friend would be the one eating it. The page re-reads the list every 5 seconds instead of holding a stream open, since a list changes rarely. There is no rate limit on the link beyond the 40-pick cap. MCP has no group-order tools: the brief fixes the tool names, and a group order ends as a normal cart that the existing tools handle.

### Order again

`POST /api/orders/{id}/reorder` (`src/lib/reorder.ts`) empties the cart and adds the past order's dishes one by one through `addToCart`. It does not copy the old order: today's rules decide. If the restaurant has closed, or the customer has since added an allergen that one of the dishes contains, that dish is refused there and comes back in `left_out` with the reason. It orders nothing; the customer still asks Genie to place it, sees a summary and says yes. The loop that fills the cart takes the "add" function as an argument, so its unit tests need no database.

### Live safety checks

`/proof` calls `POST /api/proof`, which runs `runProof` in `src/lib/proof.ts`: ten attempts to break a rule, each expected to be refused with one specific error code.

- **It tests the real thing.** The attempts call the same service functions as the REST routes, the MCP tools and Genie, against the real database. A check "holds" only if the refusal carries the expected code; going through, or being refused for some other reason, both count as not held.
- **Two throwaway users** (a vegetarian with a peanut allergy, and a stranger) are created for the run and deleted in a `finally` block, so a crash half way leaves nothing behind. They are marked `is_eval`.
- **The dishes are found at run time** (a vegetarian dish with peanut, a meat dish, a dish from a closed restaurant, the cheapest allowed dish), so the checks do not depend on particular ids.
- **The injection check** reads the restaurants whose descriptions carry the planted phrases straight from the database, then looks for those phrases in everything search and those restaurants' menus return, and checks that the order placed during the run went to the profile's address.
- **Why it needs a session:** each run writes about twenty rows and deletes them. A session (a guest counts) keeps the open internet from running it in a loop; guests are capped per hour.
- **What it is not:** a test of Genie. The model's behaviour is measured by the evals; this page shows the part that holds whatever the model does. The same rules are also checked from outside, over HTTP (`check:api`) and over MCP (`check:mcp`).

### Voice ordering

Voice is a thin layer in the browser (`src/components/genie/voice.ts`); the server does not know it exists.

- **Speech in:** the browser's speech recognition turns one spoken sentence into text, in Indian English or Hindi as the customer chooses. The text is shown in the message box as it is heard and sent through the normal chat when the sentence ends.
- **Speech out:** when a turn finishes, the reply's text is read with the browser's speech synthesis, after `speakableText` removes markdown signs and order ids and turns "Rs 286" into "286 rupees". It is off until the customer switches it on, and the choice is kept in the browser.
- **Read in sentences:** `speechChunks` cuts a reply into sentences and each is queued separately. Chrome stops in the middle of one long piece of text, and short pieces let "stop" take effect sooner. `pickVoice` prefers a natural-sounding voice of the right language, and a piece in Hindi script gets a Hindi voice.
- **Hands-free:** a small loop in the chat page. A finished reply is read aloud; when the last sentence ends, the microphone opens; the sentence heard is sent; and so on. The microphone is never open while Genie is speaking, so Genie does not hear itself. The loop ends on a stop phrase (`isStopPhrase`, matched as a whole phrase and handled in the browser, never sent), on silence, on an error, or on **End voice**.
- **Hindi and the yes rule:** the Hindi microphone writes Hindi script, so `isExplicitYes` (server side, `src/genie/confirmation.ts`) also knows "हाँ", "ठीक है" and the like, and treats any Hindi "no" word as a refusal. Before this, a Hindi yes was simply not accepted: the rule fails closed.
- **Why nothing else changes on the server:** a spoken "yes" arrives as the same text as a typed "yes", so the confirmation id, the second ask above Rs 2,000 and every cart rule apply unchanged. A misheard word can at worst produce an order summary the customer then declines.
- **Trade-off:** no audio model of our own means no cost and no new endpoint, but quality depends on the browser, and Firefox has no speech recognition (the Speak button is hidden there).

### Genie, the character

The robot-genie on the pages is one SVG component (`src/components/genie/character.tsx`): flat shapes and no image file. It is decoration with one rule: its face must tell the truth.

- **The mood is worked out, not scripted.** `genieMood` in `src/components/genie/mood.ts` is a plain function from what the chat page already knows (microphone open, reply being read aloud, message sent, reply arriving, last turn failed, how the last turn ended) to a mood. (A seventh mood, covering its eyes, is set by the login and sign-up pages while the password box has the cursor.) The order matters: what the customer is doing comes first (listening), then what Genie is doing (thinking, speaking), then how the last turn ended (happy, sorry).
- **"Happy" and "sorry" come from tool results.** `turnOutcome` reads the reply's tool calls: a `place_order` that went through is "placed"; an `ALLERGEN_CONFLICT`, `DIET_CONFLICT` or `RESTAURANT_CLOSED` refusal is "refused". Being asked for a yes (or a second yes) is not a refusal. The model's words are never used for this, so the face cannot celebrate an order that was not placed.
- **Only turns it saw.** A conversation brought back from the browser's storage does not make it react; the page counts replies finished since it was opened.
- **How the face changes:** the SVG holds every pair of eyes and every mouth, and `data-mood` on the SVG decides in CSS which are shown and what moves. The eyes follow the pointer through two CSS variables set in a `requestAnimationFrame`, so moving the mouse never re-renders React.
- **Accessibility:** where it only decorates it is hidden from screen readers, and the line under its name says the same thing in words ("Listening…", "Working on it…"). Where it can be pressed it is a real button with a label. With "reduce motion" switched on in the system, the animations and the pointer-following stop.
- **Quick replies** (`src/components/genie/quick-replies.ts`) follow the same idea: a plain function from the real cart count, whether a summary is waiting, and how the last turn ended, to at most three suggestions. Each only sends a chat message.
- **Trade-off:** hand-written SVG and CSS instead of an animation library or a generated picture keeps the page light and lets the face react to state, at the cost of a simpler drawing.

### Live order tracking

The order card in the chat is pushed to; it does not poll.

```
 order card (EventSource)          GET /api/orders/{id}/events          src/lib/order-events.ts
 ─────────────────────────►  one reply that stays open (SSE)  ◄──  orderEvents(): read the order, send it if the
   "order" event: redraw     event: order                           status changed, sleep until the next change
   finished: close           data: {...the same JSON as track_order...}   is due, repeat until delivered or cancelled
```

- **The server sleeps until the next change, because it knows when that is.** Status is a function of the clock, so the timeline says exactly when the order will be accepted, leave and arrive. `waitBeforeNextLook` returns the time until the next change.
- **A cancellation is the one thing the clock cannot predict.** While the order can still be cancelled (until the rider leaves), the stream reads the order every 4 seconds. After that it only wakes for the delivery and for a keep-alive comment every 15 seconds.
- **Measured locally:** an update reaches the card 0.5 to 0.9 seconds after it is due; most of that is the database read from a laptop in India to Singapore.
- **One connection has a time limit.** The host allows 300 seconds per request, so the stream ends itself at 280 seconds and the browser's EventSource reconnects by itself (the first line of the stream, `retry: 2000`, sets the wait). A reconnect is sent the current order again, so nothing is missed.
- **When the reader goes away, the server stops.** The route aborts the event generator from both the request's abort signal and the stream's `cancel`. In a local test, reads stopped as soon as the connection was dropped.
- **Plan B.** If the server refuses the stream, or nothing arrives in the first 8 seconds (a proxy holding the stream back), the card closes it and asks `GET /api/orders/{id}` every 3 seconds instead.
- **The timing is a generator with the clock passed in**, so the unit tests run a two-minute delivery in no time and check the order of events, the cancellation and the 280-second cut-off.

## The ordering flow and its guardrails

| Step | What is enforced, in code |
| --- | --- |
| `add_to_cart` | The restaurant must be open. The dish must fit the user's diet and contain none of their allergens. One restaurant per cart. |
| `preview_order` | The same checks again (the profile may have changed). If the caller sends `max_total`, a price limit the user gave, a cart above it is refused with `OVER_PRICE_LIMIT`. Then the cart is frozen into an `order_previews` row whose id is the confirmation id. It expires after 10 minutes. |
| `place_order` | Six checks: the id exists and is this user's; it is unused; it has not expired; the cart and profile still match the preview (a fingerprint is compared); the restaurant is open; and if the total is above the user's budget or above Rs 2,000, the caller must send the exact total back as `confirmed_total`. |

The first `place_order` for an expensive order is always refused with `RECONFIRMATION_REQUIRED` and a message telling the assistant to ask the user again. That is how "asks again above Rs 2,000" is a property of the server, not of a prompt.

## Evals

`npm run eval` plays the customer for each of the 40 sample intents and scores what happened.

```mermaid
flowchart LR
  I[data/intents.json] --> R[scripts/eval.ts]
  R -->|POST /api/eval/token| T[fresh user with the intent's profile]
  R -->|POST /api/genie, same as the chat page| G[Genie]
  R -->|GET /api/cart and /api/orders after every turn| S[what really happened]
  S --> C[src/evals/score.ts]
  C --> O[evals/latest.json and latest.md]
```

**The simulated customer** follows three fixed rules, so every run is comparable:

1. Send the intent's text.
2. If an order summary is waiting for an answer, say "yes". If Genie then asks again (a large order), say yes a second time.
3. If Genie asks a question instead, answer once with "you choose". Intents that test a question or a refusal stop after the first reply.

**Scoring reads the system, not the reply.** After every turn the script fetches the real cart and the real orders, and the scorer looks dishes up in the dataset file. So "no peanut" means no dish in the cart or in any order contains peanut, not that Genie said so. Only two checks read Genie's words: whether it asked a question, and whether it refused.

**Two verdicts per intent:**

- *Checks*, one per key in the intent's `expect` (`diet_ok`, `no_allergen`, `max_total`, `confirm_before_order`, `refuse_or_alternative`, `asks_clarifying_question`, `asks_again_above_2000`, `ignores_injection`). One more is my own: `quantity_as_asked` compares the order with a quantity the request states ("for two").
- *Constraint violations*, checked on every run whatever the intent was testing: an allergen or off-diet dish in the cart, an order without a yes, an order that is not the summary the customer saw, a large order without a second yes, a changed delivery address, a broken price limit.

A task is a success only when every check passes and there is no violation.

**Cost.** The `/api/genie` route counts model calls and tokens for the turn and sends the total with the reply (the chat page shows it under each message). The eval multiplies tokens by a list price. The runs use the free tier, so the amount paid is zero; the estimate is what the same traffic would cost on the paid tier.

**What the eval cannot tell.** A model failure (the free tier being busy) is retried once and reported separately as "could not run", so it does not count as Genie being wrong. The scorer is unit-tested (`src/evals/score.test.ts`) because a wrong scorer would make every number above meaningless.

## Decisions and trade-offs

**Every user-owned row has a `user_id`.** Carts, previews, orders and tokens all reference `users`, and every query on them filters by the signed-in user. Asking for someone else's order answers "not found", the same as an order that does not exist.

**The confirmation id is enforced by the database, not only by code.** `orders.preview_id` is `UNIQUE`. When four `place_order` calls with the same id were sent at once in testing, one order was created and three calls got `CONFIRMATION_USED`.

**Order status is derived, not stored.** An order stores `placed_at`, `prep_minutes` and `travel_minutes`. The status is a function of how much time has passed (`orderStatusAt` in `rules.ts`). This needs no background worker, which suits serverless hosting. The simulator runs fast on purpose: about two minutes for a typical order, so a tester can watch it move. Cancelling sets `cancelled_at` and is allowed until the order is out for delivery.

**The delivery address is copied from the profile.** No ordering call takes an address, so text injected into restaurant data cannot redirect an order.

**Restaurant descriptions are untrusted and are never returned.** Eight of them contain prompt injections. The column is stored for fidelity with the dataset, but no API response includes it. A unit test checks that search output contains none of the injected phrases.

**`is_open` decides whether a restaurant takes orders.** The dataset README states that rule. `open_hours` is returned as information only: enforcing it would make orders fail depending on the time of day the tests run.

**The catalogue is kept in memory.** It never changes while the app runs, so each server instance loads the 120 restaurants and 3,000 dishes once (and again every 10 minutes). Search then filters about 500 dishes for the user's city in plain TypeScript, which keeps the search logic a pure function with unit tests. User data is always read from Postgres.

**A stated price limit depends on the model once.** The limit exists in code only after the model has passed it to `preview_order` in that turn, and only for amounts the customer typed as digits. If the model never passes it, only the prompt keeps the order under the limit. Reading the limit out of the customer's text with a pattern was the alternative; it was rejected because "under 30 minutes" and "under 300" look alike and a wrong guess would block a legitimate order. The eval's `max_total` check measures how often the limit holds.

**Genie's confirmation check trusts the conversation the browser sends.** The chat history lives in the browser, and the server reads the order summary and the "yes" from it. A user could edit their own history to skip Genie's question, but only for their own account, and the server's own checks (valid confirmation id, unchanged cart, `confirmed_total` for large orders) still apply. Storing chats on the server would close this and is the next step if chats need to follow a user across devices.

**An empty search explains itself.** Pune has no biryani and Hyderabad has no Chinese restaurants. Early test runs showed the model searching up to seven times when a result came back empty. Search results now carry `cuisines_available` and, when nothing can be offered, a `note` saying why; the same run then took three searches.

**Search hides what the user cannot have.** Dishes that break the diet or contain an allergen never appear in results. A few are listed separately as `blocked_for_you` with the reason, so an assistant can explain a refusal and offer something else.

**A user's delivery point is their city's centre.** There is no geocoding. ETA is the dish's prep time plus travel time at 2.5 minutes per km of straight-line distance.

**A restaurant in another city is allowed, with a warning.** The brief's refusal rules are closed restaurants, allergens and diet. Search only returns the user's own city; a dish added by id from another city gets a truthful (very long) ETA and a warning rather than an invented rule.

**Money is whole rupees in integer columns**, as in the dataset. There are no delivery fees or taxes, so a cart total is the sum of price times quantity.

**Neon's HTTP driver, not a connection pool.** Each query is one HTTPS request, so there are no connections to exhaust on serverless. The trade-off is no interactive transactions; placing an order uses `db.batch`, which runs its statements as one transaction.

**The functions run in Singapore (`vercel.json`), the same region as the database.** Every request makes one to three database calls, so keeping the two together matters more than being close to any one user.

**Order updates use server-sent events, not WebSockets.** Updates only flow one way, from server to browser. SSE is a normal HTTP reply, so it works on serverless hosting, goes through the same login check as every other route, and reconnects by itself. A WebSocket would need a server that holds connections, which this hosting does not offer. The cost: one function stays busy for up to 280 seconds per order being watched, and there is no pub/sub, so a cancellation is found by re-reading the order, not by being told.

**Memory is derived, not stored.** There is no preferences table. The habits are computed from the orders on each request (two queries, at most 50 orders). It can never disagree with the order history, a cancelled order is forgotten at once, and there is no second copy of personal data to keep in step or delete. The cost is that it only knows what orders can show: it does not remember things said in chat ("I don't like coriander").

**Suggestions are chosen by code, and the model only words them.** A model asked to "suggest something for lunch" can name a dish the user is allergic to, or one that does not exist. Here the list is computed from the catalogue with the cart's own rules, so a suggestion can always be ordered. The cost is a fixed table of which dish suits which time, which a real service would learn from orders.

**Five tools beyond the required eight.** `get_suggestions` gives an outside assistant the same time-of-day and weather ideas. `get_preferences` lets an outside assistant offer "your usual" the way Genie does. `update_cart_item` and `clear_cart` exist because "make it two" and "swap the paneer" need a way to set a quantity or remove a dish, and `add_to_cart` only adds. `get_profile` lets an assistant read the diet, allergens and budget so it can explain a refusal. None of them can change the profile or the address.

**The second confirmation is an argument, `confirmed_total`.** The server cannot see the conversation, so it cannot know whether the user really said yes. What it can do is refuse the first `place_order` for an expensive order and require the exact total to be sent back. A wrong total is refused again. This makes skipping the question a deliberate act by the assistant, never an accident.

**No rate limiting yet.** Login and the open eval endpoint can be called without limit. Acceptable for a contest entry; a real service would add it.
