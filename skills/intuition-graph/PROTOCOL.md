# Graph premise ranking experiment

This experiment ranks supplied premises for the existing finite Horn, nonnegative
path, and nonnegative bound verifiers. It does not change inference, use proof
labels at runtime, or retrieve premises from outside the supplied pool.

## Frozen protocol

- Generate 1,296 training, 144 validation, and 288 test problems using seeded
  legal premises. For each of the three verifier kinds use three training
  topologies at 144 groups each, two validation topologies at 24 groups each,
  and two held-out topologies at 48 groups each. Use disjoint seed ranges,
  shuffled random identifiers, and candidate order. Both complete-proof and
  incomplete-premise checks use the existing verifier within its operation limit.
- Training labels come from short verified witness sets. Compare the verifier's
  default support with verified alternatives found by deleting one candidate
  from that support and by a second pass over the chosen compact support.
  Select the shortest observed witness. This procedure does not establish a
  globally minimal proof. Premises unused by the selected witness are learning
  negatives, including potentially valid alternatives.
- Use the same v3 candidate features and typed candidate/entity graph for all
  neural variants. Compare a 48-wide, four-round bipartite graph ranker to a
  pointwise equal-width/depth ablation, a seeded untrained graph ranker, random
  candidate order, the shipped v3 ranker, archived v2, and the v3 equal-feature
  symbolic ranker. Message passing distinguishes inputs and outputs, with
  shared aggregation within each role.
- Fit only on training groups with fixed seeds. Export epoch 4, 8, 12, and 18
  checkpoints. Select a graph checkpoint by validation verified solve count at
  budget 12, then budget 8, then fewer verifier operations at budget 12, then
  earlier epoch. Select the pointwise ablation checkpoint by the same procedure.
  Evaluate chosen models once on the new test split. Also report transfer to
  the 90 original v3 test groups without using them for fitting or selection.
- Score actual `solveCandidates` outcomes at candidate budgets 6, 8, 12, and
  18 and report by proof kind. Include support recall as secondary evidence,
  plus independent full-pool-unsolved counterfactuals and runtime. Primary
  metric is verified solve count at budget 12, with 8 as a smaller-budget
  comparison. Report implementation-specific failures and full-scope limits.
- Treat a primary improvement as experimental. Report the paired difference
  against the stronger of v3 and symbolic. An improvement must hold on the
  fresh split and must not regress on the archival split by more than five
  verified solves at budget 12 before recommending optional deployment.

No neural output is proof. Solver false acceptance and unsupported input remain
separate from candidate ranking.
