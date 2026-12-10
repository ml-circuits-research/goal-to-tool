# Source-grounded polar reading pilot

This pilot tests affirmative yes/no questions about one selected text.
It returns yes or explicit no only when an anchored, relevant clause has
a literal supporting span. In other cases it returns unknown. It can resolve
a bare third-person pronoun from the immediately previous verified answer
in the same immutable source. It does not infer the negation of absent
facts or solve open-ended span and synthesis questions.

## Frozen evaluation plan

- Use only original procedural English and independently located U.S.
  government prose. No CoQA, SQuAD, Natural Questions, other QA benchmarks,
  their derivative failures, or their training archives enter generation,
  training, calibration, model selection or this audit.
- Make separate synthetic training, development and test splits with
  720, 144 and 240 source groups. Each group has multiple turns and a
  newly named source world. The split seed ranges, relation realizations and
  name prefixes are disjoint. Source groups never cross partitions.
- Hold back new relation realizations and document arrangements in synthetic
  test. Balance labels independently of relation type, position, answer
  word and world type. Include same-anchor wrong relations, swapped
  entities, explicit negation, contradictory clauses, unsupported targets,
  missing/stale referents and unrelated controls. Audit semantic shortcuts
  using an entity/position-only answerer and a simple lexical comparator.
- Freeze independent natural audit questions and literal cited evidence
  from public-domain government sources before training or evaluation.
  Neither source text, surface expressions nor outcomes in that small
  audit enter model training or threshold selection. Score each text
  group as one independent source when summarizing results.
- Train a small CPU neural lexical encoder to identify the relation expressed
  between raw anchored mentions. It cannot see entity names, answer
  options, group IDs, or class balance. Use literal positional and polarity
  checks in addition to model scores. Compare with a lexical matcher over
  the same anchor evidence, and an independently fit word/character
  comparator or same held-out threshold protocol. Keep available direct
  grounded rules separate from learned relation classification.
- Use only synthetic development to choose thresholds from a fixed grid.
  Require at least 98% precision among emitted answers before maximizing
  correctly answered and correctly abstained turns. Report an empty
  classifier's precision as unavailable. Run the final frozen audit with
  actual previous predictions, not gold antecedents.
- An emitted answer counts only if its polarity and exact linked evidence
  agree with the gold source. Report accuracy, explicit contradiction
  recall, unknown correctness, false emissions on unknown, precision,
  and retained antecedent correctness. Report natural out-of-scope and
  unsupported inputs separately. No changes to a live host are implied.

The initial relation families are location, composition, containment,
membership and classification. Prototype success on short controlled English
does not establish broad reading comprehension.

## Independent conflict-guard follow-up

The initial threshold sweep missed the neural precision target. On development
examples, disagreement about relation wording let one side of an explicit
same-anchor conflict through, with some follow-up errors inherited from that
decision. The second policy therefore abstains when both explicit polarities
appear with the same anchored pair, even if one clause is uncertain or speaks
about a different relation. This rule deliberately trades coverage for safety.
The fitted weights and threshold-selection rule stay fixed.

Evaluate this policy on 240 new synthetic source groups using the
`conflict-audit` seed and an additional disjoint predicate inventory.
Previously evaluated synthetic and licensed-prose groups are replay
regressions. Use a separate six-source government-prose audit for new natural
evidence. Neither new audit chooses thresholds or model weights.
