# Twiggy Genie

Order food from any AI assistant, over MCP. Entry for India AI Open, Round 2 (AI Engineer, Build).

Three pieces:

1. **Twiggy Commerce API**: restaurants, menus, carts, orders and an order-status simulator, seeded from the dataset in `data/`.
2. **Twiggy MCP server** at `/mcp`: Streamable HTTP, one bearer token per user.
3. **Genie**: Twiggy's own web chat agent, which uses the same MCP tools.

## Status

Day 1 (21 Dec): project created, dataset loaded. Nothing is deployed yet.

| Requirement | Status |
| --- | --- |
| M1 Auth and profile | Not started |
| M2 Commerce API | Not started |
| M3 MCP server | Not started |
| M4 Genie agent | Not started |
| M5 Guardrails in code | Not started |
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

To be written once the first feature runs.

## AI usage log

| Date | Tool | Used for |
| --- | --- | --- |
| 21 Dec | Claude Code | Reading the brief, summarising the dataset fields and sample intents, comparing free hosting options, running `create-next-app`, drafting this README |
