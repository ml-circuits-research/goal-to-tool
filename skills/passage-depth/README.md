# Article depth diagnostic

This experiment holds the shipped article ranking fixed. Its question is whether opening the complete source articles already retrieved would make more correct answers available to a passage reader. It uses the fixed 128-question NQ diagnostic cohort previously evaluated in nlu-demo. This is a replay for diagnosis. The question and answer keys are never used to select source articles, edit knowledge or fit a ranker.

Measure normalized reference alias presence at article ranks 1, 5 and 10, first in the shipped lead and then anywhere in the same article. Report gains and losses on exactly the same ranked documents, corpus byte volume and mean full text associated with the top ten. An alias can occur in an unrelated sentence. This is a potential-coverage measure, not answer accuracy.

Run `node skills/passage-depth/evaluate.mjs /path/to/simple-wiki-20231101.parquet /path/to/python-with-pyarrow` from goal-to-tool with the nlu-demo repository alongside it. The evaluator checks both the question corpus and the source parquet against their pinned SHA-256, and emits aggregate statistics only.

## Measured coverage

On the 128 diagnostic questions the pinned corpus contained 241,787 articles and 269,034,242 bytes of article text. The retriever selected 1,242 distinct articles across the cohort.

| Retrieved articles per question | Alias in lead | Alias anywhere in article |
| ---: | ---: | ---: |
| 1 | 30 | 34 |
| 5 | 49 | 54 |
| 10 | 53 | 60 |

At ten articles, mean source bytes per question rose from 9,152 to 19,596. Opening complete articles exposed a reference alias for seven additional questions. For 68 questions, all ten complete articles still lacked an alias. This experiment measures source availability only. It did not run the extractor or change the deployed index.
