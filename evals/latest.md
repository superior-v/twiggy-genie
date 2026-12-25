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
