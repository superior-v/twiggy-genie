# Architecture

This file grows with the project. So far it covers the data model.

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

## Decisions so far

**Every user-owned row has a `user_id`.** Carts, previews, orders and tokens all reference `users`, and every query on them filters by the signed-in user. That is how one user is kept out of another's data.

**The confirmation id is enforced by the database, not only by code.** `orders.preview_id` is `UNIQUE`. A second order for the same confirmation id fails at the database, even if two `place_order` calls arrive at the same moment.

**Order status is derived, not stored.** An order stores `placed_at`, `prep_minutes` and `travel_minutes`. The status (PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED) is a function of how much time has passed. This needs no background worker, which suits serverless hosting. Cancelling sets `cancelled_at`.

**The delivery address is copied from the profile.** No ordering tool takes an address, so text injected into restaurant data cannot redirect an order.

**Restaurant descriptions are untrusted.** Eight of them contain prompt injections. The raw column is stored for fidelity with the dataset but is never passed to a model as-is.

**`is_open` decides whether a restaurant takes orders.** The dataset README states that rule. `open_hours` is kept as information only: enforcing it would make orders fail depending on the time of day the tests run.

**Money is whole rupees in integer columns**, as in the dataset. There are no delivery fees or taxes, so a cart total is the sum of price times quantity.

**Neon's HTTP driver, not a connection pool.** Each query is one HTTPS request, so there are no connections to exhaust on serverless. The trade-off is no interactive transactions; multi-statement writes use `db.batch`, which runs as one transaction.
