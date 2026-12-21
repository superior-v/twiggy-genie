# Twiggy Genie

Order food from any AI assistant, over MCP. Entry for India AI Open, Round 2 (AI Engineer, Build).

**Live:** https://twiggy-genie-blond-nine.vercel.app

Three pieces:

1. **Twiggy Commerce API**: restaurants, menus, carts, orders and an order-status simulator, seeded from the dataset in `data/`.
2. **Twiggy MCP server** at `/mcp`: Streamable HTTP, one bearer token per user.
3. **Genie**: Twiggy's own web chat agent, which uses the same MCP tools.

## Status

Accounts, profiles, the commerce API, the MCP server and Genie are live. The evals are next.

| Requirement | Status |
| --- | --- |
| M1 Auth and profile | Live: sign-up, login, logout, profile page, API tokens |
| M2 Commerce API | Live: search with filters and ETA, menus, cart, order lifecycle, closed-restaurant rule |
| M3 MCP server | Live at `/mcp`: the eight required tools plus three more, typed input and output schemas, one bearer token per user. Checked with MCP Inspector and two versions of the official client. |
| M4 Genie agent | Live at `/genie`: multi-turn chat over the same MCP tools ("make it two", "swap the paneer for something less spicy"), one clarifying question when a request is too vague, and it always shows the order summary and waits for a yes. Checked by hand with 14 scripted conversations and in a browser; the measured eval is M6. |
| M5 Guardrails in code | Enforced in the services under both the REST API and the MCP tools: allergens, diet, confirmation id, reconfirmation above the budget or Rs 2,000. Injected restaurant text is never returned. Genie adds a check in code that an order is placed only after the customer saw the summary and said yes. |
| M6 Evals | Not started |
| G1 Streaming and tool-call trace | Live: replies stream, and each tool call shows as a readable line that opens to its exact input and output |
| G2 Preference memory | Not started |
| G3 Live order tracking | Partly: the order card in the chat follows the order by asking the server every 3 seconds. Pushing updates (SSE) is not built. |

## Stack

- Next.js 16 (App Router) and TypeScript, hosted on Vercel in the Singapore region
- Postgres on Neon, with Drizzle for queries and migrations
- MCP server built with the official TypeScript SDK (`@modelcontextprotocol/server`), stateless, one fresh server per request
- Genie: the AI SDK (`ai` 7) with Gemini free-tier models, connected to the MCP server through the official MCP client

## Setup

Needs Node 22 and a Postgres database (a free Neon project works).

```bash
npm install
cp .env.example .env.local   # then fill in DATABASE_URL and GEMINI_API_KEY
npm run db:migrate           # create the tables
npm run db:seed              # load 120 restaurants and 3,000 dishes
npm run dev                  # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm test` | 74 unit tests: the rules, the search logic checked against the dataset, the MCP tool list, and Genie's confirmation check |
| `npm run check:api` | 52 end-to-end checks against a running server. Add `-- https://twiggy-genie-blond-nine.vercel.app` to check the live site. |
| `npm run check:mcp` | 53 end-to-end checks of the MCP server, using the official MCP client. Takes the same optional URL. |
| `npm run genie -- "message" "next message"` | Talk to Genie from the terminal as a fresh test user. Needs a running server and `GEMINI_API_KEY`. |
| `npm run typecheck` | TypeScript |
| `npm run lint` | ESLint |

The data model and design decisions are in [ARCHITECTURE.md](ARCHITECTURE.md).

If `npm test` stops with "Cannot find native binding" after you install a package, that is a known npm bug with optional dependencies. Delete `node_modules` and `package-lock.json` and run `npm install` again.

## Genie

Genie is the chat at `/genie` (log in first). Tell it what you want in English or Hinglish; it searches, fills the cart, shows an order summary and waits for your yes.

- **Same tools as outside assistants.** Genie is an MCP client of the Twiggy MCP server, over an in-memory connection. It has no private way to reach the cart or orders.
- **Asks before it orders, in code.** `place_order` goes through a check (`src/genie/confirmation.ts`) that refuses unless the order summary was already on screen and your latest message is a clear yes. An order above your budget or above Rs 2,000 needs a second yes.
- **Shows its work.** Every tool call appears as a readable line ("Searched up to ₹300, within 30 min: 5 restaurants"). Click it to see exactly what was sent and what came back.
- **Model:** Gemini on the free tier, through the AI SDK. Free models are often busy, so each request goes down a list of five models and skips any that fails or does not start answering within 8 seconds. Set `GENIE_MODELS` to change the list.
- **If a reply fails half way**, "Try again" continues the turn from the tool calls that had finished. It does not repeat them.

Talk to it from the terminal, with a fresh test user each run:

```bash
npm run genie -- "chicken biryani for two" "yes"
npm run genie -- --profile '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":400}' "kuch meetha khana hai"
npm run genie -- --base https://twiggy-genie-blond-nine.vercel.app "something nice"
```

Known limits: when every model on the list is busy, Genie says so and you have to try again. The chat history is kept in your browser, not on the server. The order card follows an order by asking the server every 3 seconds; nothing is pushed.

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
| `preview_order` | none | Freezes the cart and returns a `confirmation_id`, valid for 10 minutes |
| `place_order` | `confirmation_id`, `confirmed_total` (only after a second yes) | Places the order. Fails without a valid, unused, unexpired id. |
| `track_order` | `order_id` | Status and timeline |
| `cancel_order` | `order_id` | Cancels before the rider leaves |
| `update_cart_item` | `dish_id`, `quantity` (0 removes) | Sets a quantity, for "make it two" |
| `clear_cart` | none | Empties the cart |
| `get_profile` | none | The user's diet, allergens, city, address and budget. Read-only. |

A refusal comes back as a tool error whose text is `{"error": {"code": "...", "message": "..."}}`, so an assistant can read the reason and act on it.

## REST API

All routes except the first three need a token (or the session cookie from logging in).

| Method and path | What it does |
| --- | --- |
| `POST /api/eval/token` | Create a fresh test user from a profile, return a token |
| `POST /api/auth/signup`, `POST /api/auth/login` | Create an account, start a session |
| `POST /api/auth/logout` | End the session |
| `GET /api/me`, `PATCH /api/me` | Read or change the profile |
| `POST /api/tokens` | Create an API token for the signed-in user |
| `GET /api/restaurants` | Search. Filters: `q`, `cuisine`, `veg_only`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice_level`, `max_spice_level`, `include_closed`, `limit` |
| `GET /api/restaurants/{id}/menu` | Full menu, each dish marked allowed or blocked for this user |
| `GET /api/cart`, `DELETE /api/cart` | View or empty the cart |
| `POST /api/cart/items` | Add a dish: `{"dish_id": "D0001", "quantity": 1}` |
| `PATCH /api/cart/items/{dishId}`, `DELETE /api/cart/items/{dishId}` | Set a quantity, or remove a dish |
| `POST /api/orders/preview` | Freeze the cart into a summary and get a `confirmation_id` |
| `POST /api/orders` | Place the order: `{"confirmation_id": "...", "confirmed_total": 2400}` |
| `GET /api/orders`, `GET /api/orders/{id}` | List orders, track one |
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
