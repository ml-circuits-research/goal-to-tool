# Experimental question equivalence reranker

This offline experiment reranks questions from the existing [Natural Questions Open training archive](https://github.com/google-research-datasets/natural-questions/blob/fb26a3073b1fe636c97302890a27b491d6530130/nq_open/NQ-open.train.jsonl). The archive and this experiment's training examples derive from the CC BY-SA 3.0 training split. Each accepted answer retains its original archive line, source question, citation and model score. For identical questions and surviving paraphrases, the reader requires a common answer alias before returning candidates.

Weighted lexical retrieval selects up to 24 source questions. A trained 13-feature logistic classifier scores each pair using scope, relation and lexical alignment features. The reader requires agreement on question class, ordered content terms, qualifiers and role terms, and abstains when the learned score falls below 0.9. The score is specific to the sampled training task and is not an estimated probability of factual correctness.

The learned threshold and ranking produced no measured improvement over the same guard without the learned threshold. The experiment stays outside the default retrieval path.

## Local runtime

From the project root, run `node skills/question-equivalence/build.mjs` to emit the standalone 53 KiB module. Pass the existing `qa-questions.zip` as bytes into the module, which verifies the pinned training archive digest. There are no new model assets, remote calls, or runtime dependencies.

```js
import {loadQuestionEquivalence} from './question-equivalence.mjs';

const ranker = await loadQuestionEquivalence(archiveBytes);
const result = ranker.lookup(questionText);
```

`lookup` returns `equivalent`, `unmatched`, or `ambiguous`. An equivalent result includes up to eight ranked `candidates`, each with `answer`, `sourceQuestion`, `source`, `citation`, `recordId`, and `score`. Unmatched and ambiguous results return an empty candidate list. Use this as an experimental evidence source. The caller remains responsible for validating the standalone semantic request and how it handles an archive answer.

With fetch disabled, the bundle opened the full archive in 685 ms on Node. A warmed short question had 1.7 ms median lookup time over 20 repeated queries.

## Training and evaluation

```sh
node skills/question-equivalence/train.mjs skills/qa-retrieval/dist/qa-questions.zip
node --test skills/question-equivalence/equivalence.test.mjs
```

Add `--write` to regenerate `model.mjs`. The trainer uses the same 87,925-row archive for retrieval and samples three disjoint evaluation groups by hashing the original entity text. Alternate query text is generated independently of ranked output. The fit uses 2,066 labeled pairs including lexical distractors. Threshold selection uses calibration only, penalizing each false acceptance or wrong positive five times the credit for a correct result. The held-out split uses new entities, different surface transformations, and additional passive and possessive paraphrases. No NQ development or test data is used.

| Evaluation | Correct narrow rewrites | Correct structural rewrites | Wrong positives | Accepted negative queries |
| --- | ---: | ---: | ---: | ---: |
| Calibration | 119/120 | — | 0 | 1/720 |
| Held out | 118/120 | 0/25 | 0 | 0/720 |
| Held out with threshold disabled | 118/120 | 0/25 | 0 | 0/720 |

The lexical top 24 contained the originating record for all 145 held-out positive queries. The lexical top one contained it for 141. The experiment rejected two held-out positive queries because candidate answers disagreed. Unit tests separately verify agreeing and disagreeing duplicates, literal provenance, and negative role, date, entity, qualifier, and argument-order changes.

These synthetic examples measure restricted transformations. They do not establish precision on natural paraphrases or identify all semantically independent questions that may share content terms. The strict admissibility guard rejects productive linguistic changes such as active to passive voice, even when retrieval finds the source.
