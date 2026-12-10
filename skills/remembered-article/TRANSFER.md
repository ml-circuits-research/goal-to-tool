# Remembered article transfer in Node

The opt-in produced two correct, source-cited answers on the 60 clearly supported follow-ups. The baseline produced one. The change gained two answers and lost one. Both arms gave eight wrong or unsupported answers from other articles across the 110-dialogue sample.

| Outcome | Off | On |
|---|---:|---:|
| Intended article confirmed before follow-up | 80/110 | 80/110 |
| Correct answer with intended article citation, clearly supported subset | 1/60 | 2/60 |
| Clarifying response | 9/110 | 9/110 |
| Wrong on a nominally supported prompt, citing another article | 4/77 | 4/77 |
| Unsupported reply on a counterfactual prompt, citing another article | 4/33 | 4/33 |
| Abstention | 92/110 | 91/110 |

The eight executions of the scoped tools yielded two supported answers, five verification stops and one extraction stop. All eight were in the nominally supported stratum. The control arm comparison demonstrates that the option added no observed wrong answer. The 33 counterfactual controls did not trigger a scoped read, which limits what can be inferred about its verification precision.

- **Gain**. “Who directed it?” after the *Plunder Road* overview returned Hubert Cornfield. The baseline found no usable passage. [Cited article](https://simple.wikipedia.org/wiki/Plunder_Road)
- **Gain**. “Who directed it?” after the *Silkwood* overview returned Mike Nichols. The baseline retrieved a directed-energy article and abstained. [Cited article](https://simple.wikipedia.org/wiki/Silkwood)
- **Loss**. “Who edited it?” after *The Reagan Diaries* returned Douglas Brinkley with the correct citation in the baseline. The scoped verifier stopped on the same article. The source explicitly says “The book is edited by Douglas Brinkley.” The scoped path does not verify that second-sentence ownership. [Cited article](https://simple.wikipedia.org/wiki/The_Reagan_Diaries)
- **Unchanged plausible wrong answer**. “What is its largest city?” after *Shandong* yielded Kansas City from the Kansas City article. The Shandong article gives Qingdao. [Expected article](https://simple.wikipedia.org/wiki/Shandong) [Returned article](https://simple.wikipedia.org/wiki/Kansas_City,_Kansas)

Among the 60 clear positives, 28 ordinary semantic plans took precedence, 13 dialogues failed to confirm the intended article, 12 confirmed the intended article but the scoped projection did not admit the follow-up, five reached scoped verification and stopped, and two solved. The largest measurable opportunity is correctly routed and bounded contextual reads after ordinary unresolved property plans. This study did not tune the option or test a wider route.

## Protocol

The input manifest was frozen before execution at SHA-256 `e2b2797d5a5bcd6fcd18f3eb18eb0337e3d87f2735464ba4df3b4b268673fdaa`. The seed-ranked scan selected 110 distinct stock lead articles, with 7 positive candidates and 3 counterfactuals for each of 11 relation families. A source-only audit of the 77 positive candidates excluded 17 from the strict subset for references to different subjects, weak or contingent wording, or ambiguous evidence. It recorded alternative source-attested answers separately. Counterfactuals asked about a related property for which the lead lacked the corresponding lexical witness. “Unsupported” is judged against the selected article, not a global assertion that no such fact exists.

Both arms used the same host `d2cb9b80bec25d5d1c77b79e04954dbdd96cd333`, toolkit `97fb05041c6ef021a6b8762efc267814cf727fa8`, and shipped reader and model assets. The option flag was the only arm difference. Each dialogue used a fresh session, one of three ordinary introductory forms, the displayed choice ordinal when the intended article appeared in an ambiguity list, and one of three natural follow-up forms. Evaluation compared actual calls and cited source IDs. The gold value, witness and control label were only used in scoring. Arm order was alternated by row. Four local Node workers completed all cases without browser execution.

The stock leads are from Simple English Wikipedia contributors, snapshot `20231101.simple`, CC BY-SA 3.0, with UTF-16 citation offsets and source URLs preserved in the raw traces. [Pinned corpus](https://huggingface.co/datasets/wikimedia/wikipedia/tree/3e1f92c331f318af862b87e2319ed5dc26d80f5d/20231101.simple) [License](https://creativecommons.org/licenses/by-sa/3.0/).
