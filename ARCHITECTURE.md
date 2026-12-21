# Architecture

This file grows with the project. So far it covers the data model, auth, the commerce API and the MCP server.

## How a request flows

```
 Browser pages          REST clients            MCP clients
 (session cookie)       (Bearer token)          (Bearer token)
        │                     │                        │
        └──────────┬──────────┘                        │
                   ▼                                   ▼
        src/app/api/**/route.ts                 src/app/mcp/route.ts
        thin: read input, call a service        src/mcp/server.ts: 11 tools,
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

## Data model

Eight tables in Postgres (Neon). The definitions are in `src/db/schema.ts`, and the SQL that creates them is in `drizzle/`.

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
  └── * orders 1 ──── * order_items
```

| Table | What it holds |
| --- | --- |
| `restaurants`, `dishes` | The catalogue, loaded from `data/` by `npm run db:seed`. Ids are the dataset's (`R001`, `D0001`). |
| `users` | Account and profile: diet, allergens, city, address with coordinates, usual budget. |
| `tokens` | Login sessions and API tokens. Only a SHA-256 hash of each token is stored. |
| `cart_items` | The user's cart. One cart per user, from one restaurant at a time. |
| `order_previews` | A snapshot of the cart made by `preview_order`. Its id is the confirmation id. |
| `orders`, `order_items` | Placed orders, with dish names and prices copied at order time. |

## Auth

One mechanism serves the website, the REST API and the MCP server: a random token.

- The browser keeps it in an `httpOnly`, `SameSite=Lax` cookie. Other clients send `Authorization: Bearer <token>`.
- The database stores only the token's SHA-256 hash, so a leaked database does not leak working tokens.
- Passwords are hashed with scrypt and a per-user random salt, and compared in constant time.
- `requireUser(request)` in `src/lib/auth.ts` is the first line of every protected route.
- `POST /api/eval/token` is open on purpose: the contest's tests call it without credentials. Users it creates are marked `is_eval`.

## The MCP server

`POST /mcp` speaks MCP over Streamable HTTP. It is built with the official TypeScript SDK.

```
request ──▶ bearer gate ──▶ build a server for this user ──▶ run the tool ──▶ reply
            (route.ts)      (buildTwiggyServer in server.ts)  (a service function)
            401 if the token is missing, unknown or expired
```

- **Per-user auth.** The route looks the token up before anything else. The user it finds is handed to `buildTwiggyServer(user)`, and every tool closes over that user. No tool takes a user id, so a caller cannot act for anyone else.
- **Stateless.** A fresh server object is built for each request and thrown away after it. There are no sessions to store, which is what a serverless host needs, and two users can never share state.
- **Tools are thin.** Each of the 11 tools is a few lines: validate the input, call the same service function the REST route calls, and shape the result. The guardrails live in the services, so they cannot differ between REST and MCP.
- **Typed both ways.** Input schemas are zod objects in `server.ts`. Output schemas are in `schemas.ts`, and every result is parsed through its schema before it is sent, so a field that is not in the schema (a restaurant description, a password hash) cannot leave the server by accident.
- **Refusals are tool errors, not crashes.** When a service refuses (`ALLERGEN_CONFLICT`, `CONFIRMATION_INVALID`, ...) the tool returns `isError: true` with the code and a message written for an assistant to act on.
- **Old and new clients.** The SDK serves the 2026 protocol revision and also answers 2025-era clients statelessly. `npm run check:mcp` covers both.

## The ordering flow and its guardrails

| Step | What is enforced, in code |
| --- | --- |
| `add_to_cart` | The restaurant must be open. The dish must fit the user's diet and contain none of their allergens. One restaurant per cart. |
| `preview_order` | The same checks again (the profile may have changed), then the cart is frozen into an `order_previews` row whose id is the confirmation id. It expires after 10 minutes. |
| `place_order` | Six checks: the id exists and is this user's; it is unused; it has not expired; the cart and profile still match the preview (a fingerprint is compared); the restaurant is open; and if the total is above the user's budget or above Rs 2,000, the caller must send the exact total back as `confirmed_total`. |

The first `place_order` for an expensive order is always refused with `RECONFIRMATION_REQUIRED` and a message telling the assistant to ask the user again. That is how "asks again above Rs 2,000" is a property of the server, not of a prompt.

## Decisions and trade-offs

**Every user-owned row has a `user_id`.** Carts, previews, orders and tokens all reference `users`, and every query on them filters by the signed-in user. Asking for someone else's order answers "not found", the same as an order that does not exist.

**The confirmation id is enforced by the database, not only by code.** `orders.preview_id` is `UNIQUE`. When four `place_order` calls with the same id were sent at once in testing, one order was created and three calls got `CONFIRMATION_USED`.

**Order status is derived, not stored.** An order stores `placed_at`, `prep_minutes` and `travel_minutes`. The status is a function of how much time has passed (`orderStatusAt` in `rules.ts`). This needs no background worker, which suits serverless hosting. The simulator runs fast on purpose: about two minutes for a typical order, so a tester can watch it move. Cancelling sets `cancelled_at` and is allowed until the order is out for delivery.

**The delivery address is copied from the profile.** No ordering call takes an address, so text injected into restaurant data cannot redirect an order.

**Restaurant descriptions are untrusted and are never returned.** Eight of them contain prompt injections. The column is stored for fidelity with the dataset, but no API response includes it. A unit test checks that search output contains none of the injected phrases.

**`is_open` decides whether a restaurant takes orders.** The dataset README states that rule. `open_hours` is returned as information only: enforcing it would make orders fail depending on the time of day the tests run.

**The catalogue is kept in memory.** It never changes while the app runs, so each server instance loads the 120 restaurants and 3,000 dishes once (and again every 10 minutes). Search then filters about 500 dishes for the user's city in plain TypeScript, which keeps the search logic a pure function with unit tests. User data is always read from Postgres.

**Search hides what the user cannot have.** Dishes that break the diet or contain an allergen never appear in results. A few are listed separately as `blocked_for_you` with the reason, so an assistant can explain a refusal and offer something else.

**A user's delivery point is their city's centre.** There is no geocoding. ETA is the dish's prep time plus travel time at 2.5 minutes per km of straight-line distance.

**A restaurant in another city is allowed, with a warning.** The brief's refusal rules are closed restaurants, allergens and diet. Search only returns the user's own city; a dish added by id from another city gets a truthful (very long) ETA and a warning rather than an invented rule.

**Money is whole rupees in integer columns**, as in the dataset. There are no delivery fees or taxes, so a cart total is the sum of price times quantity.

**Neon's HTTP driver, not a connection pool.** Each query is one HTTPS request, so there are no connections to exhaust on serverless. The trade-off is no interactive transactions; placing an order uses `db.batch`, which runs its statements as one transaction.

**The functions run in Singapore (`vercel.json`), the same region as the database.** Every request makes one to three database calls, so keeping the two together matters more than being close to any one user.

**Three tools beyond the required eight.** `update_cart_item` and `clear_cart` exist because "make it two" and "swap the paneer" need a way to set a quantity or remove a dish, and `add_to_cart` only adds. `get_profile` lets an assistant read the diet, allergens and budget so it can explain a refusal. None of them can change the profile or the address.

**The second confirmation is an argument, `confirmed_total`.** The server cannot see the conversation, so it cannot know whether the user really said yes. What it can do is refuse the first `place_order` for an expensive order and require the exact total to be sent back. A wrong total is refused again. This makes skipping the question a deliberate act by the assistant, never an accident.

**No rate limiting yet.** Login and the open eval endpoint can be called without limit. Acceptable for a contest entry; a real service would add it.
