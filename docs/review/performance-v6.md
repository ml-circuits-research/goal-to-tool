# Local latency measured in v6

[Script](../../scripts/benchmark-v6.mjs) and [SOP results](../../runs/review-v6/latency.sop) allow reproducing the measurement. The local report profile is [latency-schema.sop](../../runs/review-v6/latency-schema.sop). The measurement was performed on 10 December 2026, with Node **24.22.3**, Linux x64; environment-reported CPU: **AMD EPYC 9V74 80-Core Processor**. The JavaScript algorithm for each request is sequential; the processor name does not mean that 80 cores were used for planning.

| Measured case | Samples | Calls per sample | Median | p95 |
|---|---:|---:|---:|---:|
| Exact request in a new session | 40 | 2 | 4,593 ms | 7,615 ms |
| Misspelled written concept, question and confirmation | 40 | 2 | 7,236 ms | 12,376 ms |
| Ambiguous query, selecting a candidate | 40 | 2 | 9,214 ms | 29,466 ms |
| Two functions and real CLI | 20 | 3 | 68,938 ms | 94,085 ms |
| Diagnostic for a missing premise | 40 | 0 | 1,574 ms | 2,900 ms |

Each family has three warm-up iterations excluded from statistics. The timer covers session construction where applicable, catalog runtime loading/compilation, search, calls, observation validation, and producing the public reports. Source data is read before the timer, and the function/command targets are registered only once. The CLI case includes spawning the child process at each sample.

In cases with a question, the confirmation is sent immediately by the script. User thinking time is not measured. The script checks the status and the actual number of calls at each iteration. It does not use a mock that directly returns the planner's response; the functions perform their own computations. The dialog's file tools still operate in a small simulated world, without I/O to an external service.

The values show that the new mechanisms can run in milliseconds on CPU for these catalogs and small contexts. They do not estimate the cost of a long plan, a very large vocabulary, a long conversation, on-disk persistence, or an external API. Neither the median nor p95 is an SLA, a multicore benchmark, or a controlled comparison with an LLM.

For millions of facts, the application must keep the corpus in an external store and selectively load premises via indexed queries. For billions of facts, measurements and a backend appropriate to the volume are required; this review did not perform that test. [Storage](../architecture/storage.md) and [the v4 review](version-4.md) describe the indexes and historical measurements. Their numbers are not remeasurements of v6.

```sh
node scripts/benchmark-v6.mjs
```

The optional numeric argument sets 10..200 samples; the family with CLI remains limited to 20. The script only rewrites its own reports from `runs/review-v6/`. When comparing two versions, use the same machine, the same catalogs, the same limits, and the same report/log configuration.
