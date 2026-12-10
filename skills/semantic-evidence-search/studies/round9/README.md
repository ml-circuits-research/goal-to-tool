# Round 9 WH evidence-window shadow

The fixed procedure is in [PROTOCOL.md](PROTOCOL.md). The scorer verified the serialized prediction SHA-256 `2828ada9bf6af8e88de503c651d5095f0320cebd7184a471fc9f9b36ade573d0` before reading any reference answers. It checks all 269 questions and validates every emitted span against the original story. Inference used the existing combined sentence ordering, the exact original question and the shipped local reader bundle, SHA-256 `0a3213eac424e5e8e61b6f2a66af79d9605de2056248cb79eddb510aba70081a`. The archive was `b90c69ef2a9253dfa546636232077f05acc0e3d82989e60fa4a1336b0abd0413`. Prior replies remained the baseline's own replies throughout the panel.

| All final replies, 269 turns | EM | Token F1 |
| --- | ---: | ---: |
| Saved primary | 20.54 | 24.00 |
| With shadow responses | 23.51 | 27.22 |
| Difference | +2.97 | +3.22 |

Of 269 turns, 81 had been solved. Among the remaining rows, 84 were polar or alternatives, 23 lacked an explicit asked role, five had an invalid or non-query circuit, and one lacked a semantic goal. The experiment attempted 75 clean unanswered non-polar queries. It emitted on 11 and otherwise preserved the visible baseline answer. Eight matched an exact reference alias, one was a partial match, and two had zero token overlap. No two corroborated candidates triggered the close-conflict gate. Because both windows overlap 100% of the nominated sentence and share rank context, agreement checks span stability. It does not establish independent support for the antecedent or event.

## Review of all changed replies

The semantic review gives seven supported/helpful answers, one contextual ambiguity despite exact reference match, one partial, one plausible wrong given the degraded history, and one clear wrong event.

| Turn | Proposed text | Adjudication |
| --- | --- | --- |
| 3g0… / 12 | puppy food | Helpful. The previous turns identify Snow and the story states what the narrator fed him. |
| 3kj… / 9 | six | Contextually ambiguous. Rose has six babies, which matches the references. The recent answers still concern Luna, a farmhouse and socks. They do not securely bind “she” to Rose. |
| 3m1… / 3 | his brother's birthday | Helpful. Billy's trip identifies the scene. The passage says he bought the beef for that birthday. |
| 3az… / 17 | the Spaniards were driven from the town | Helpful. The prior verified answer identifies Leyden and the story supplies exactly this cause. |
| 3ob… / 2 | Richmond, Virginia | Partial. Virginia is the scope of the governor's race. The Richmond dateline adds unnecessary city specificity. |
| 3ob… / 11 | Richmond | Helpful. The passage gives Richmond as the site of the conditional concession speech. |
| 3bv… / 3 | Sunday | Helpful. The two prior verified turns identify the discovery at Churchill Downs. Its sentence gives Sunday. |
| 336… / 11 | his mom | Plausible wrong. The preceding baseline incorrectly took the school reaction back to brushing and whining. His mother saw that earlier incident. The intended school incident involves a teacher. The evidence does not resolve the intended “this.” |
| 3xc… / 14 | Harvard Law School | Helpful. The prior answer identifies Ben Emmerson by position. The passage says he announced the investigation plans there. |
| 354… / 5 | Tony | Helpful. The same sentence identifies both children and calls Tony Greta's older brother. |
| 354… / 12 | the corner | Clearly wrong event. They went to the corner before buying anything. The story explicitly says they walked home with their ice cream. |

## Runtime and replay

One Node process used 246 model reads. Initialization took 573 ms and total elapsed time including initialization was 9.16 s. The 75 admitted per-turn attempts took 89 ms median, 271 ms p95 and 308 ms maximum. This measures only the local model experiment on saved rankings, with no NLU work, download or live history regeneration.

Run from the workspace root with the locally staged inputs and shipped assets. The scripts use exclusive-create output paths so a new run cannot replace the frozen results.

```sh
node tmp/evidence-window-transfer/predict.mjs
node tmp/evidence-window-transfer/score.mjs <prediction-sha256>
```

The aggregate supports a causal trial with a controlled antecedent and event check before returning a matched span. The measured gain is a shadow delta with real original history. It does not estimate what later turns would do after an augmented answer.
