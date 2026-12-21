# Twiggy Genie

Order food from any AI assistant, over MCP. Entry for India AI Open, Round 2 (AI Engineer, Build).

Three pieces:

1. **Twiggy Commerce API**: restaurants, menus, carts, orders and an order-status simulator, seeded from the dataset in `data/`.
2. **Twiggy MCP server** at `/mcp`: Streamable HTTP, one bearer token per user.
3. **Genie**: Twiggy's own web chat agent, which uses the same MCP tools.

## Status

Day 1 (21 Dec): project created, database tables defined, dataset loaded into Postgres, rule functions written and unit-tested. Nothing is deployed yet.

| Requirement | Status |
| --- | --- |
| M1 Auth and profile | Not started |
| M2 Commerce API | Not started |
| M3 MCP server | Not started |
| M4 Genie agent | Not started |
| M5 Guardrails in code | Rules written and unit-tested in `src/lib/rules.ts`; not yet wired into the API |
| M6 Evals | Not started |
| G1 Streaming and tool-call trace | Not started |
| G2 Preference memory | Not started |
| G3 Live order tracking | Not started |

## Planned stack

- Next.js 16 (App Router) and TypeScript, hosted on Vercel
- Postgres on Neon
- MCP server with the official TypeScript SDK
- Genie agent with the AI SDK and a free-tier model with tool calling

## Setup

Needs Node 22 and a Postgres database (a free Neon project works).

```bash
npm install
cp .env.example .env.local   # then fill in DATABASE_URL and GEMINI_API_KEY
npm run db:migrate           # create the tables
npm run db:seed              # load 120 restaurants and 3,000 dishes
npm run dev
```

Other commands: `npm test` (unit tests), `npm run typecheck`, `npm run lint`.

The data model and design decisions are in [ARCHITECTURE.md](ARCHITECTURE.md).

## AI usage log

| Date | Tool | Used for |
| --- | --- | --- |
| 21 Dec | Claude Code | Reading the brief, summarising the dataset fields and sample intents, comparing free hosting options, running `create-next-app`, drafting this README |
| 21 Dec | Claude Code | Drafting the database schema, seed script and ARCHITECTURE.md |
| 21 Dec | Claude Code | Drafting the rule functions (diet, allergens, delivery time, order status) and their unit tests; analysing the dataset to pick the travel-speed constant |
