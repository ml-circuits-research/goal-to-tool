# Catalog of 100 default tools

This index comes from the tool definitions used at runtime. The [default catalog](../../catalog/default) contains contracts, bindings, and knowledge. The `tools.sop` file defines each argument schema. The tool family guides explain the algorithms and their limits.

| Family | Tools |
|---|---:|
| deduction | 5 |
| verification | 3 |
| propositional | 6 |
| abduction | 5 |
| induction | 5 |
| graph | 9 |
| constraint | 4 |
| heuristic | 2 |
| exact-math | 5 |
| calculation | 3 |
| collections | 1 |
| relations | 2 |
| intervals | 3 |
| combinatorics | 1 |
| probability | 2 |
| decision | 4 |
| conversation-history | 10 |
| conversation-memory | 10 |
| conversation-task | 8 |
| conversation-question | 2 |
| metareasoning | 5 |
| retrieval | 2 |
| search | 1 |
| learning | 1 |
| communication | 1 |

## deduction

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `logic.horn.normalize` | Normalize finite ground Horn facts and rules, retaining explicit negative literals. | Arguments and declared context |
| `logic.horn.forward` | Compute the least Horn closure with explicit derivation support. | `logic.horn.normalize` |
| `logic.horn.explain` | Extract only the derivation ancestors supporting the requested Horn conclusion. | `logic.horn.forward` |
| `logic.horn.consistency` | Find explicit positive/negative contradictions in a completed Horn closure. | `logic.horn.forward` |
| `logic.horn.backchain` | Regress a query through ground Horn rules and report a proof or missing leaves. | `logic.horn.normalize` |

## verification

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `logic.horn.verify-proof` | Verify an ordered proof against exact input facts and rule IDs. | Arguments and declared context |
| `graph.path.verify` | Verify each edge of a supplied path and compute its least parallel-edge cost. | `graph.normalize` |
| `csp.verify` | Check a supplied complete assignment against original domains and constraints. | Arguments and declared context |

## propositional

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `logic.proposition.evaluate` | Evaluate a finite Boolean formula under a total assignment. | Arguments and declared context |
| `logic.proposition.satisfy` | Find a model of a finite Boolean formula or exhaust its assignments. | Arguments and declared context |
| `logic.proposition.entails` | Test finite propositional entailment by searching for a countermodel. | Arguments and declared context |
| `logic.proposition.equivalent` | Compare two formulas over all their shared finite assignments. | Arguments and declared context |
| `logic.proposition.counterexample` | Find an assignment falsifying a proposed universal Boolean claim. | Arguments and declared context |
| `logic.cnf.unit-propagate` | Propagate unit clauses and detect conflicts without claiming general SAT completeness. | Arguments and declared context |

## abduction

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `logic.abduction.enumerate` | Enumerate consistent abducible subsets whose Horn closure explains all observations. | Arguments and declared context |
| `logic.abduction.minimal` | Keep subset-minimal explanations after complete finite enumeration. | `logic.abduction.enumerate` |
| `logic.abduction.discriminate` | Find unobserved consequences that distinguish minimal hypotheses. | `logic.abduction.minimal` |
| `logic.abduction.check` | Verify one proposed explanation for consistency and sufficiency. | Arguments and declared context |
| `logic.abduction.rank` | Rank minimal hypotheses by explicitly supplied additive assumption costs. | `logic.abduction.minimal` |

## induction

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `induction.conjunction.learn` | Learn the most specific equality conjunction shared by all positive examples. | Arguments and declared context |
| `induction.conjunction.predict` | Apply a verified training-fit conjunction to a new feature record. | `induction.conjunction.learn` |
| `induction.sequence.fit` | Fit bounded arithmetic, geometric and quadratic sequence hypotheses. | Arguments and declared context |
| `induction.table.counterexamples` | Find labeled examples that contradict an explicit equality-conjunction hypothesis. | Arguments and declared context |
| `induction.rule.score` | Measure precision, recall and confusion counts for an explicit learned conjunction. | Arguments and declared context |

## graph

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `graph.normalize` | Validate explicit graph identities, endpoints, direction and finite edge weights. | Arguments and declared context |
| `graph.reachable` | Compute reachable vertices with bounded breadth-first exploration. | `graph.normalize` |
| `graph.shortest-path` | Find a minimum-weight path using bounded Dijkstra exploration. | `graph.normalize` |
| `graph.topological` | Produce a topological order or a residual blocked by directed cycles. | `graph.normalize` |
| `graph.strong-components` | Partition a directed graph into strongly connected components. | `graph.normalize` |
| `graph.articulation` | Find articulation vertices of a finite undirected graph. | `graph.normalize` |
| `graph.minimum-spanning` | Construct a minimum spanning forest by Kruskal edge selection. | `graph.normalize` |
| `graph.bipartite` | Check two-colorability and return a conflict edge when it fails. | `graph.normalize` |
| `graph.critical-path` | Compute earliest starts and makespan for precedence-constrained node durations. | `graph.normalize` |

## constraint

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `csp.normalize` | Validate finite domains and explicit binary constraints. | Arguments and declared context |
| `csp.ac3` | Enforce arc consistency and retain reasons for removed domain values. | `csp.normalize` |
| `csp.solve` | Find a finite-CSP solution with MRV ordering and bounded backtracking. | `csp.ac3` |
| `csp.all-different` | Prune all-different domains by testing perfect-matching support for each value. | Arguments and declared context |

## heuristic

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `csp.mrv` | Choose an unresolved variable by minimum remaining values, breaking ties by degree. | Arguments and declared context |
| `decision.set-cover` | Construct a greedy weighted cover of explicitly listed requirements. | Arguments and declared context |

## exact-math

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `math.rational.evaluate` | Evaluate an explicit arithmetic expression using bounded exact rational arithmetic. | Arguments and declared context |
| `math.integer.gcd` | Compute a greatest common divisor and a Bezout certificate. | Arguments and declared context |
| `math.integer.mod-inverse` | Find a modular multiplicative inverse with an exact gcd witness. | Arguments and declared context |
| `math.integer.chinese-remainder` | Solve compatible modular congruences, including non-coprime moduli. | Arguments and declared context |
| `math.linear.solve` | Solve a finite rational linear system by exact Gauss-Jordan elimination. | Arguments and declared context |

## calculation

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `math.polynomial.evaluate` | Evaluate a polynomial and its derivative by Horner recurrences. | Arguments and declared context |
| `math.statistics.describe` | Compute descriptive statistics with online variance accumulation. | Arguments and declared context |
| `math.unit.convert` | Convert affine units only when their explicitly declared dimensions agree. | Arguments and declared context |

## collections

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `set.operations` | Compute finite set algebra and exact inclusion relations over string identities. | Arguments and declared context |

## relations

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `relation.transitive-closure` | Compute positive-length reachability closure of a finite declared relation. | Arguments and declared context |
| `relation.equivalence-classes` | Build the least equivalence classes generated by explicit equality pairs. | Arguments and declared context |

## intervals

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `interval.normalize` | Normalize half-open intervals into a sorted disjoint union. | Arguments and declared context |
| `interval.intersection` | Intersect two finite unions of half-open intervals. | Arguments and declared context |
| `interval.earliest-fit` | Find the earliest continuous interval of a requested length after an optional lower bound. | `interval.normalize` |

## combinatorics

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `combinatorics.matching` | Find a maximum bipartite matching using augmenting paths. | Arguments and declared context |

## probability

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `probability.bayes` | Condition an explicit finite prior on an explicitly supplied observation likelihood. | Arguments and declared context |
| `probability.entropy` | Compute Shannon entropy of an explicit normalized finite distribution. | Arguments and declared context |

## decision

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `decision.expected-utility` | Rank actions by expected utility after an explicit Bayesian update. | `probability.bayes` |
| `decision.pareto` | Find nondominated alternatives under explicitly directed numerical criteria. | Arguments and declared context |
| `decision.minimax` | Choose a maximin action against a finite set of adversarial outcomes. | Arguments and declared context |
| `decision.information-gain` | Rank finite diagnostic questions by expected entropy reduction under declared likelihoods. | Arguments and declared context |

## conversation-history

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `history.list-turns` | List archived turn identity, task concept and execution status. | Arguments and declared context |
| `history.find-turns` | Find turns containing a literal text fragment or an exact task concept. | Arguments and declared context |
| `history.get-request` | Retrieve the immutable original and effective circuit of one archived turn. | Arguments and declared context |
| `history.get-observations` | Retrieve tool observations, excluding rejected responses unless explicitly requested. | Arguments and declared context |
| `history.get-questions` | Retrieve the clarification questions actually asked in one turn. | Arguments and declared context |
| `history.get-answers` | Retrieve the answers actually supplied in one archived turn. | Arguments and declared context |
| `history.get-task-status` | Report archived execution status from a retrieved request work product. | `history.get-request` |
| `history.compare-requests` | Compare wire records and exact text of two archived effective requests. | Arguments and declared context |
| `history.provenance` | Locate an operation in the archive and report acceptance and source turn. | Arguments and declared context |
| `history.summarize` | Produce a deterministic status summary from the retrieved turn list. | `history.list-turns` |

## conversation-memory

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `memory.list-facts` | List active confirmed main-branch facts; hypotheses require explicit branch selection. | Arguments and declared context |
| `memory.find-facts` | Find facts by exact concept, canonical identity or literal value fragment. | Arguments and declared context |
| `memory.inspect-fact` | Inspect a fact, including source, epistemic status, revision and explicit support IDs. | Arguments and declared context |
| `memory.find-conflicts` | Find unequal active assertions about the same concept and identity in a branch. | Arguments and declared context |
| `memory.trace-support` | Traverse explicit support links and report missing or inactive premises. | `memory.inspect-fact` |
| `memory.propose-change` | Record a proposed new assertion or correction without applying it. | Arguments and declared context |
| `memory.apply-change` | Apply a current proposal and invalidate dependent derived facts. | Arguments and declared context |
| `memory.retract-fact` | Retract an accepted fact and transitively invalidate dependent conclusions. | Arguments and declared context |
| `memory.assume` | Record a hypothetical fact in a named branch without promoting it to confirmed context. | Arguments and declared context |
| `memory.compare-branches` | Compare the canonical identities and values of two hypothesis branches. | Arguments and declared context |

## conversation-task

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `task.list` | List workspace tasks with revision, parent and lifecycle state. | Arguments and declared context |
| `task.inspect` | Inspect the current task circuit and its explicit obligation ledger. | Arguments and declared context |
| `task.add` | Create a task in the workspace without executing its circuit. | Arguments and declared context |
| `task.propose-revision` | Propose a new semantic-goal circuit while preserving protected restrictions. | Arguments and declared context |
| `task.apply-revision` | Apply an unstale task revision, retaining history and resetting its support ledger. | Arguments and declared context |
| `task.suspend` | Suspend a current workspace task without cancelling external operations. | Arguments and declared context |
| `task.resume` | Reactivate a suspended workspace task without replaying an archived invocation. | Arguments and declared context |
| `task.progress` | Compare expected obligations with the explicitly recorded support ledger. | `task.inspect` |

## conversation-question

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `question.list` | List open or resolved questions and their typed choices. | Arguments and declared context |
| `question.resolve` | Record a typed answer to one current question without inferring new facts from it. | Arguments and declared context |

## metareasoning

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `guidance.goal-gap` | Compare requested patterns with supplied evidence and retain exact witness indices. | Arguments and declared context |
| `guidance.rank-obligations` | Order subgoals by an explicit expected gain/cost heuristic with blockers and risk. | Arguments and declared context |
| `guidance.information-gain` | Calculate entropy reduction of complete disjoint answer partitions of weighted hypotheses. | Arguments and declared context |
| `guidance.progress-assess` | Compare explicit progress counters without equating a heuristic improvement with task completion. | Arguments and declared context |
| `guidance.choose-strategy` | Select an applicable declared strategy under a cost budget; report the heuristic used. | Arguments and declared context |

## retrieval

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `guidance.backward-relevance` | Compute a bounded backward Horn dependency slice; select candidate premises, not proved consequences. | Arguments and declared context |
| `intuition-relevance` | Rerank a bounded candidate pool with the trained CPU neural model; return suggestions for formal checking. | Arguments and declared context |

## search

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `guidance.frontier-step` | Perform a bounded best-first search slice and retain its frontier. Independently validate any returned path. | Arguments and declared context |

## learning

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `intuition.feedback-record` | Record an explicitly verified or unknown feedback event for offline training preparation. | Arguments and declared context |

## communication

| Tool | Operation | Prerequisites supplied by other tools |
|---|---|---|
| `answer.progress-cnl` | Render a search observation as an English answer or an explicit intermediate contribution. | `guidance.frontier-step` (accepts partial progress) |

