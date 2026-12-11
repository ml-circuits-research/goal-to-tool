# Fit-only structural selection protocol

This experiment tests whether an active method library reduced to one method per
observed interface can avoid the search failure of the complete fit archive.

- The fit archive is the existing [58 verified expressions](../library.sop), with
  SHA-256 `8a472944627b260b765b293329bc1a1ed51fb9e33071db94adfb874dde8ce664`.
  Fit seeds are 11–18 and use five archive variants per seed.
- The selector partitions by exact ordered typed semantic-goal pattern, literal
  condition slots, output datatype and typed frontier. The closed input format
  has no guard-bearing methods. It picks lowest sum of declared operation costs,
  then fewest operations, then lexical order of the canonical expression
  structure. Proof counts, source or provider attributes and held-out outcomes
  do not rank methods. One method tests the smallest active basis for each
  observed interface. The archive still retains every alternative. The active
  selector can lose a useful method when two methods share an interface.
- The [selected library](selected.sop) has SHA-256
  `7765f17e8c7ec90e03a1c50118495cf04011aad9fba431d1d4c9f286d09b1c8b`.
  It retains one five-operation set expression and one two-operation
  cardinality expression.
- The [frozen panel](frozen.sop) has SHA-256
  `00217d882089b25835ab03a4768910a7356cee14797dcd221711c6b23a09da79`.
  It fixes 40 distinct semantic-goal circuits from seeds 1001–1040, five
  contrasts per circuit, and an atomic catalog digest for each episode. There is
  one held-out composition family with different request parameters.
- The three arms use no library, the full archive or the selected library. Each
  episode rotates arm order by its zero-based index modulo three. All arms use
  the same world, catalog builder, independent terminal-value oracle and
  ordinary native planner. The caps are 20 calls, 20 cost, 2,048 expansions per
  primary planning invocation, 64 solutions and depth 32. Native observations
  and plan proofs are recorded separately from compile-time applications.
- A verified answer needs a native solved outcome, an independent exact answer
  match and no pending original roles. A robust request must verify on all five
  variants. The primary threshold is at least 10 additional robust requests
  versus the no-library arm, zero false-verified outcomes and observed
  composition through native tools. The full archive arm isolates the effect
  of selection. Compare native planner timing separately from compilation and
  offline fitting. An exhausted budget is censored.

Compatible providers remain eligible through their existing contracts. This
experiment does not establish equivalence of archived methods or measure
language interpretation and public question answering.
