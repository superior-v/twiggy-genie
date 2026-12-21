# Twiggy Genie

Order food from any AI assistant, over MCP. Entry for India AI Open, Round 2 (AI Engineer, Build).

**Live:** https://twiggy-genie-blond-nine.vercel.app

Three pieces:

1. **Twiggy Commerce API**: restaurants, menus, carts, orders and an order-status simulator, seeded from the dataset in `data/`.
2. **Twiggy MCP server** at `/mcp`: Streamable HTTP, one bearer token per user.
3. **Genie**: Twiggy's own web chat agent, which uses the same MCP tools.

## Status

Accounts, profiles and the commerce API are live. The MCP server, Genie and the evals are next.

| Requirement | Status |
| --- | --- |
| M1 Auth and profile | Live: sign-up, login, logout, profile page, API tokens |
| M2 Commerce API | Live: search with filters and ETA, menus, cart, order lifecycle, closed-restaurant rule |
| M3 MCP server | Not started |
| M4 Genie agent | Not started |
| M5 Guardrails in code | Enforced in the commerce API: allergens, diet, confirmation id, reconfirmation above the budget or Rs 2,000. Injected restaurant text is never returned. |
| M6 Evals | Not started |
| G1 Streaming and tool-call trace | Not started |
| G2 Preference memory | Not started |
| G3 Live order tracking | Not started |

## Stack

- Next.js 16 (App Router) and TypeScript, hosted on Vercel in the Singapore region
- Postgres on Neon, with Drizzle for queries and migrations
- Planned: MCP server with the official TypeScript SDK; Genie with the AI SDK and a free-tier model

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
| `npm test` | 40 unit tests: the rules and the search logic, checked against the dataset |
| `npm run check:api` | 52 end-to-end checks against a running server. Add `-- https://twiggy-genie-blond-nine.vercel.app` to check the live site. |
| `npm run typecheck` | TypeScript |
| `npm run lint` | ESLint |

The data model and design decisions are in [ARCHITECTURE.md](ARCHITECTURE.md).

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
