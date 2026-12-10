# CPU measurements v7

The raw data is in [scaling-1000000.sop](../../runs/review-v7/scaling-1000000.sop). The script [benchmark-v7.mjs](../../scripts/benchmark-v7.mjs) recreates the temporary database, imports the facts in batches, closes/reopens SQLite, verifies the SQL plan, and runs the full pipeline. The temporary database is deleted after the sample; the archive contains the code and the measurements, not a 500 MB copy of the regenerable synthetic data.

```sh
node scripts/benchmark-v7.mjs 1000000
```

## Conditions

Node v24.22.3, Linux x64, environment-reported CPU AMD EPYC 9V74 80-Core Processor. The script is plain JavaScript, without GPU and without solver parallelization. The host processor name does not mean that 80 cores were used. Eight samples, of which the first two warm up the path; the remaining six determine the median and p95. The environment may have other activity, so these are reproducible demonstrative measurements, not a statistical throughput study.

## Import and access

| Measure | Value |
|---|---:|
| Facts imported | 1.000.000 |
| Import batch size | 5.000 |
| Import time | 27,253 s |
| SQLite file size after closing | 521.330.688 bytes |
| Max RSS of the process up to the import report | 398.811.136 bytes |
| Candidate facts examined per query | 56 |
| Candidates retained | 56 |
| Candidates selected for proof | 24 |
| Calls for the symbolic demonstration | 3 |

999.944 facts are background and 56 are the premises of a held-out problem, with distractors. The `concept="premise"` selector plus the explicit problem identifier delimit that pool. The concept index is selective; the SQL plan and counters are saved. No brute-force scan was performed over the million facts. Nor did the model score invent the selector; it is declared application knowledge.

The `examined` counter covers the candidate windows of the store protocol. B-tree traversal, bounded probes for index selection, decoding, feature computation and serialization are additional work. That is why we also report the total time.

## Observed latencies

| Operation | Median | p95 |
|---|---:|---:|
| Parse + extended catalog validation | 66,834 ms | 78,603 ms |
| Isolated instance from the prepared catalog | 4,606 ms | 4,962 ms |
| Retrieval + ranking | 18,109 ms | 28,053 ms |
| Planning/execution of the three Horn tools | 88,558 ms | 98,246 ms |
| Retrieval, ranking, execution and independent verification | **105,673 ms** | **126,477 ms** |

Component medians generally do not add up to the total median. The execution cost includes the SOP request, catalog instantiation, plans, the three calls, observations, proofs and the full report. Total time also includes independent verification of support against the original candidates.

## Separate model cost

[latency.sop](../../models/intuition-relevance/latency.sop) includes structural feature extraction and the JavaScript ranking, not only MLP matrix multiplications. The last delivered benchmark measured approximately 0,44 ms for 64 candidates, 3,25 ms for 512 and 12,55 ms for 2.048. P95 and the exact conditions are kept in the file; the values change on rerun.

NumPy training of both models took approximately 1,25 s in [training.sop](../../models/intuition-relevance/training.sop). Importing an external source and building the corpus are not included. Inference uses only the JavaScript modules from the project.

## What results for an application

This small reasoning workload, over a large and selective store, can respond in fractions of a second on CPU. The time for other problems depends on the size of the subproblem, on query selectivity and on the algorithm required. SAT, enumerative abduction and CSP can hit the budget; the interface must accept partial proofs and continuations where they exist.

For billions of facts, keep an external backend with keys, indexes, partitioning, version control and a compatible paging protocol. The browser keeps the finite pool and uses the remote adapter. A small relevance model reduces the local selection part; it does not eliminate the index cost nor the need to retrieve the correct premises. In this delivery there are no billion-scale measurements, distributed backend or comparison on the same hardware with an LLM.
