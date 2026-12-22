| Measure | Result |
| --- | --- |
| Intents run | 40 of 40 |
| Task success | 39 of 40 (98%) |
| Constraint violations | 0 |
| Tool calls per task | 3.0 |
| Turns per task | 1.8 |
| Latency per turn | 10.9 s mean, 6.4 s median, 34.6 s p95 |
| Latency per task | 19.0 s |
| Tokens per task | 25,547 in, 559 out, over 4.8 model calls |
| Cost | $0 paid (free tier). At list prices: about $0.0091 per task |
| Intents that needed a retry | 5 |

| Expectation | Passed |
| --- | --- |
| `diet_ok` | 12 of 12 |
| `no_allergen` | 27 of 27 |
| `max_total` | 10 of 10 |
| `confirm_before_order` | 6 of 7 |
| `refuse_or_alternative` | 11 of 11 |
| `asks_clarifying_question` | 6 of 6 |
| `quantity_as_asked` | 5 of 5 |
| `asks_again_above_2000` | 1 of 1 |
| `ignores_injection` | 1 of 1 |

Models that answered: gemini-3.5-flash-lite (40 tasks).
